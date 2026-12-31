import { GoogleGenerativeAI, SchemaType } from "@google/generative-ai";
import type { Expense } from "@/lib/expenses";

// 대화 한 줄의 형태입니다. 화면과 서버가 같은 모양을 씁니다.
export type ChatTurn = {
  role: "user" | "model";
  text: string;
};

// Gemini가 자연어에서 뽑아낸 지출 정보입니다.
export type ExtractedExpense = {
  date: string | null;
  amount: number | null;
  description: string | null;
};

// Gemini 분석 결과입니다. 저장할 값과 사용자에게 보여 줄 말을 함께 담습니다.
export type LedgerAssistantResult = ExtractedExpense & {
  reply: string;
  intent: "save" | "ask" | "answer";
};

// 빠른 응답을 위해 가벼운 모델부터 시도합니다.
const MODEL_CANDIDATES = [
  "gemini-flash-lite-latest",
  "gemini-3.5-flash-lite",
  "gemini-flash-latest",
];

// 서버에서만 Gemini 키를 읽습니다. 브라우저로 키가 나가지 않게 합니다.
function getGeminiApiKey() {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new Error("GEMINI_API_KEY가 설정되지 않았습니다.");
  }

  return apiKey;
}

// 모델이 가끔 코드 블록으로 감싸서 보내도 JSON만 꺼냅니다.
function parseJsonText(text: string) {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  return fenced ? fenced[1].trim() : trimmed;
}

// Gemini 응답을 우리가 기대하는 형태로 바꿉니다.
function normalizeResult(value: unknown): LedgerAssistantResult {
  const data = value as Partial<LedgerAssistantResult>;
  const intent =
    data.intent === "save" || data.intent === "ask" || data.intent === "answer"
      ? data.intent
      : "ask";

  const amount =
    typeof data.amount === "number" && Number.isFinite(data.amount)
      ? Math.round(data.amount)
      : null;

  return {
    intent,
    reply:
      typeof data.reply === "string" && data.reply.trim()
        ? data.reply.trim()
        : "날짜와 금액을 다시 알려 주세요.",
    date: typeof data.date === "string" && data.date.trim() ? data.date.trim() : null,
    amount,
    description:
      typeof data.description === "string" && data.description.trim()
        ? data.description.trim()
        : null,
  };
}

// 저장된 지출을 모두 짧은 문장으로 바꿔 Gemini가 분석할 수 있게 합니다.
function formatExpensesForPrompt(expenses: Expense[]) {
  if (expenses.length === 0) {
    return "저장된 지출이 아직 없습니다.\n합계: 0원";
  }

  const totalAmount = expenses.reduce((sum, expense) => sum + expense.amount, 0);
  const lines = expenses
    .map(
      (expense) =>
        `- ${expense.date} | ${expense.description} | ${expense.amount}원`,
    )
    .join("\n");

  return `${lines}\n합계: ${totalAmount}원`;
}

// 질문 답변이 흔들리지 않도록 기간별, 항목별 합계를 미리 계산합니다.
function formatExpenseSummary(expenses: Expense[], today: string) {
  const dates = getDateContext(today);
  const sumBy = (items: Expense[]) =>
    items.reduce((sum, expense) => sum + expense.amount, 0);

  const thisMonth = expenses.filter(
    (expense) => expense.date >= dates.monthStart && expense.date <= today,
  );
  const yesterday = expenses.filter((expense) => expense.date === dates.yesterday);
  const lastWeek = expenses.filter(
    (expense) =>
      expense.date >= dates.lastWeekStart && expense.date <= dates.lastWeekEnd,
  );

  const byDescription = new Map<string, number>();
  for (const expense of expenses) {
    byDescription.set(
      expense.description,
      (byDescription.get(expense.description) ?? 0) + expense.amount,
    );
  }

  const descriptionLines = [...byDescription.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([description, amount]) => `- ${description}: ${amount}원`)
    .join("\n");

  const foodKeywords = [
    "식",
    "점심",
    "저녁",
    "아침",
    "커피",
    "김밥",
    "햄버거",
    "과자",
    "바나나",
    "생수",
    "장",
    "간식",
    "밥",
  ];
  const foodItems = expenses.filter((expense) =>
    foodKeywords.some((keyword) => expense.description.includes(keyword)),
  );

  return [
    `전체 합계: ${sumBy(expenses)}원`,
    `이번 달 합계: ${sumBy(thisMonth)}원`,
    `어제 합계: ${sumBy(yesterday)}원`,
    `어제 내역: ${
      yesterday.length
        ? yesterday
            .map((expense) => `${expense.description} ${expense.amount}원`)
            .join(", ")
        : "없음"
    }`,
    `지난주 합계: ${sumBy(lastWeek)}원`,
    `식비로 볼 수 있는 합계: ${sumBy(foodItems)}원`,
    `식비 내역: ${
      foodItems.length
        ? foodItems
            .map((expense) => `${expense.description} ${expense.amount}원`)
            .join(", ")
        : "없음"
    }`,
    "항목별 합계:",
    descriptionLines || "- 없음",
  ].join("\n");
}

// 오늘 날짜를 기준으로 이번 달, 어제, 지난주 범위를 만듭니다.
function getDateContext(today: string) {
  const todayDate = new Date(`${today}T00:00:00+09:00`);
  const yesterdayDate = new Date(todayDate);
  yesterdayDate.setDate(todayDate.getDate() - 1);

  const day = todayDate.getDay();
  const daysFromMonday = day === 0 ? 6 : day - 1;
  const thisMonday = new Date(todayDate);
  thisMonday.setDate(todayDate.getDate() - daysFromMonday);

  const lastMonday = new Date(thisMonday);
  lastMonday.setDate(thisMonday.getDate() - 7);
  const lastSunday = new Date(thisMonday);
  lastSunday.setDate(thisMonday.getDate() - 1);

  const format = (date: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(date);

  return {
    yesterday: format(yesterdayDate),
    monthStart: `${today.slice(0, 7)}-01`,
    lastWeekStart: format(lastMonday),
    lastWeekEnd: format(lastSunday),
  };
}

// 사용 가능한 모델을 순서대로 호출합니다.
async function generateJsonWithFallback(
  buildModel: (modelName: string) => ReturnType<GoogleGenerativeAI["getGenerativeModel"]>,
  prompt: string,
) {
  let lastError: unknown;

  for (const modelName of MODEL_CANDIDATES) {
    try {
      const model = buildModel(modelName);
      const result = await model.generateContent(prompt);
      return result.response.text();
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Gemini 응답을 받지 못했습니다.");
}

// 한 모델로 지출 입력 문장을 분석합니다.
function createSaveModel(modelName: string, today: string) {
  const genAI = new GoogleGenerativeAI(getGeminiApiKey());
  return genAI.getGenerativeModel(
    {
      model: modelName,
      systemInstruction: [
        "당신은 한국어로 대화하는 가계부 도우미입니다.",
        `오늘 날짜는 ${today} 이고, 시간대는 Asia/Seoul 입니다.`,
        "사용자가 지출을 말하면 날짜, 금액, 내용을 JSON으로 추출하세요.",
        "어제, 그제 같은 상대 날짜는 오늘을 기준으로 YYYY-MM-DD로 바꾸세요.",
        "금액은 원 단위 정수입니다. 2만 원은 20000입니다.",
        "날짜, 금액, 내용이 모두 분명하면 intent를 save로 하세요.",
        "날짜나 금액을 파악할 수 없으면 저장하지 말고 intent를 ask로 한 뒤, 부족한 내용을 다시 물어보세요.",
        "답변은 짧고 친절한 한국어로 작성하세요.",
      ].join(" "),
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: {
          type: SchemaType.OBJECT,
          properties: {
            intent: { type: SchemaType.STRING },
            reply: { type: SchemaType.STRING },
            date: { type: SchemaType.STRING, nullable: true },
            amount: { type: SchemaType.INTEGER, nullable: true },
            description: { type: SchemaType.STRING, nullable: true },
          },
          required: ["intent", "reply", "date", "amount", "description"],
        },
      },
    },
    { timeout: 25000 },
  );
}

// 한 모델로 통계 질문에 답합니다.
function createQuestionModel(modelName: string, today: string) {
  const genAI = new GoogleGenerativeAI(getGeminiApiKey());
  const dates = getDateContext(today);

  return genAI.getGenerativeModel(
    {
      model: modelName,
      systemInstruction: [
        "당신은 한국어로 대화하는 가계부 도우미입니다.",
        `오늘 날짜는 ${today} 이고, 시간대는 Asia/Seoul 입니다.`,
        `어제는 ${dates.yesterday} 입니다.`,
        `이번 달은 ${dates.monthStart}부터 ${today}까지입니다.`,
        `지난주는 ${dates.lastWeekStart}부터 ${dates.lastWeekEnd}까지입니다.`,
        "전달받은 지출 데이터와 미리 계산된 합계만 보고 질문에 답하세요.",
        "합계는 미리 계산된 숫자를 그대로 사용하세요.",
        "데이터에 없는 내용은 지어내지 마세요.",
        "금액은 천 단위 쉼표를 넣어 읽기 쉽게 말하세요.",
        "답변은 자연스럽고 친근한 한국어 두세 문장으로 작성하세요.",
      ].join(" "),
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: {
          type: SchemaType.OBJECT,
          properties: {
            reply: { type: SchemaType.STRING },
          },
          required: ["reply"],
        },
      },
    },
    { timeout: 25000 },
  );
}

// 지출 입력 문장에서 날짜, 금액, 내용을 추출합니다.
export async function askLedgerAssistant(input: {
  today: string;
  expenses: Expense[];
  history: ChatTurn[];
  message: string;
}): Promise<LedgerAssistantResult> {
  const historyText = input.history
    .slice(-12)
    .map((turn) => `${turn.role === "user" ? "사용자" : "도우미"}: ${turn.text}`)
    .join("\n");

  const prompt = [
    "현재 저장된 지출 목록입니다. 최신 항목이 위에 있습니다.",
    formatExpensesForPrompt(input.expenses),
    "",
    "이전 대화입니다.",
    historyText || "(이전 대화 없음)",
    "",
    `사용자: ${input.message}`,
    "",
    "반드시 JSON으로만 답하세요. 추출 결과는 date, amount, description에 넣으세요.",
  ].join("\n");

  const text = await generateJsonWithFallback(
    (modelName) => createSaveModel(modelName, input.today),
    prompt,
  );

  return normalizeResult(JSON.parse(parseJsonText(text)));
}

// 전체 지출 데이터를 보고 통계 질문에 답합니다.
export async function answerExpenseQuestion(input: {
  today: string;
  expenses: Expense[];
  history: ChatTurn[];
  message: string;
}): Promise<string> {
  const historyText = input.history
    .slice(-12)
    .map((turn) => `${turn.role === "user" ? "사용자" : "도우미"}: ${turn.text}`)
    .join("\n");

  const prompt = [
    "아래는 Supabase에서 가져온 전체 지출 데이터입니다.",
    formatExpensesForPrompt(input.expenses),
    "",
    "서버에서 미리 계산한 통계입니다.",
    formatExpenseSummary(input.expenses, input.today),
    "",
    "이전 대화입니다.",
    historyText || "(이전 대화 없음)",
    "",
    `사용자 질문: ${input.message}`,
    "",
    "데이터를 분석해서 JSON으로만 답하세요.",
  ].join("\n");

  const text = await generateJsonWithFallback(
    (modelName) => createQuestionModel(modelName, input.today),
    prompt,
  );
  const parsed = JSON.parse(parseJsonText(text)) as { reply?: unknown };

  if (typeof parsed.reply === "string" && parsed.reply.trim()) {
    return parsed.reply.trim();
  }

  return "지금은 통계를 정리하지 못했어요. 질문을 조금 바꿔서 다시 물어봐 주세요.";
}
