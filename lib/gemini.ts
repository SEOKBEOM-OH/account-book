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

// 금액을 1,000원처럼 읽기 쉽게 바꿉니다.
function formatWon(amount: number) {
  return `${amount.toLocaleString("ko-KR")}원`;
}

// 지출 목록의 금액을 더합니다.
function sumAmount(items: Expense[]) {
  return items.reduce((sum, expense) => sum + expense.amount, 0);
}

// YYYY-MM-DD 날짜를 달력 기준으로 며칠 옮깁니다. 서버 시간대와 상관없이 같은 날짜가 나옵니다.
function addDays(isoDate: string, days: number) {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

// YYYY-MM-DD 날짜의 요일을 구합니다. 일요일은 0입니다.
function getWeekday(isoDate: string) {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

// 오늘이 속한 달에서 몇 달 전/후의 YYYY-MM을 구합니다.
function shiftMonth(today: string, delta: number) {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
  const shiftedYear = shifted.getUTCFullYear();
  const shiftedMonth = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  return `${shiftedYear}-${shiftedMonth}`;
}

// YYYY-MM의 마지막 날을 YYYY-MM-DD로 구합니다.
function lastDayOfMonth(yearMonth: string) {
  const year = Number(yearMonth.slice(0, 4));
  const month = Number(yearMonth.slice(5, 7));
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

// 저장된 지출을 모두 짧은 문장으로 바꿔 Gemini가 분석할 수 있게 합니다.
function formatExpensesForPrompt(expenses: Expense[]) {
  if (expenses.length === 0) {
    return "저장된 지출이 아직 없습니다.\n합계: 0원";
  }

  const lines = expenses
    .map(
      (expense) =>
        `- ${expense.date} | ${expense.description} | ${expense.amount}원`,
    )
    .join("\n");

  return `${lines}\n합계: ${sumAmount(expenses)}원`;
}

// 오늘 날짜를 기준으로 이번 달, 지난달, 어제, 지난주 범위를 만듭니다.
function getDateContext(today: string) {
  const day = getWeekday(today);
  const daysFromMonday = day === 0 ? 6 : day - 1;
  const thisMonday = addDays(today, -daysFromMonday);
  const lastMonth = shiftMonth(today, -1);

  return {
    yesterday: addDays(today, -1),
    monthStart: `${today.slice(0, 7)}-01`,
    lastMonthStart: `${lastMonth}-01`,
    lastMonthEnd: lastDayOfMonth(lastMonth),
    lastWeekStart: addDays(thisMonday, -7),
    lastWeekEnd: addDays(thisMonday, -1),
  };
}

// 기간 안의 지출만 고릅니다.
function filterByRange(expenses: Expense[], start: string, end: string) {
  return expenses.filter(
    (expense) => expense.date >= start && expense.date <= end,
  );
}

// 질문 답변이 흔들리지 않도록 기간별, 항목별 합계를 미리 계산합니다.
function formatExpenseSummary(expenses: Expense[], today: string) {
  const dates = getDateContext(today);
  const thisMonth = filterByRange(expenses, dates.monthStart, today);
  const lastMonth = filterByRange(
    expenses,
    dates.lastMonthStart,
    dates.lastMonthEnd,
  );
  const yesterday = expenses.filter((expense) => expense.date === dates.yesterday);
  const lastWeek = filterByRange(
    expenses,
    dates.lastWeekStart,
    dates.lastWeekEnd,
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

  const formatItems = (items: Expense[]) =>
    items.length
      ? items
          .map((expense) => `${expense.description} ${expense.amount}원`)
          .join(", ")
      : "없음";

  return [
    `전체 합계: ${sumAmount(expenses)}원`,
    `이번 달 합계: ${sumAmount(thisMonth)}원`,
    `지난달 합계: ${sumAmount(lastMonth)}원`,
    `지난달 기간: ${dates.lastMonthStart} ~ ${dates.lastMonthEnd}`,
    `지난달 내역: ${formatItems(lastMonth)}`,
    `어제 합계: ${sumAmount(yesterday)}원`,
    `어제 내역: ${formatItems(yesterday)}`,
    `지난주 합계: ${sumAmount(lastWeek)}원`,
    `식비로 볼 수 있는 합계: ${sumAmount(foodItems)}원`,
    `식비 내역: ${formatItems(foodItems)}`,
    "항목별 합계:",
    descriptionLines || "- 없음",
  ].join("\n");
}

// Gemini가 실패해도 자주 묻는 통계 질문은 서버 계산으로 답합니다.
function buildComputedStatsReply(
  message: string,
  expenses: Expense[],
  today: string,
) {
  const dates = getDateContext(today);
  const compact = message.replace(/\s/g, "");
  const thisMonth = filterByRange(expenses, dates.monthStart, today);
  const lastMonth = filterByRange(
    expenses,
    dates.lastMonthStart,
    dates.lastMonthEnd,
  );
  const yesterday = expenses.filter((expense) => expense.date === dates.yesterday);
  const lastWeek = filterByRange(
    expenses,
    dates.lastWeekStart,
    dates.lastWeekEnd,
  );

  const describe = (label: string, items: Expense[]) => {
    if (items.length === 0) {
      return `${label} 지출은 없습니다.`;
    }

    const details = items
      .map((expense) => `${expense.description} ${formatWon(expense.amount)}`)
      .join(", ");
    return `${label} 총 지출은 ${formatWon(sumAmount(items))}입니다. 내역은 ${details}입니다.`;
  };

  if (/지난달|저번달|전월/.test(compact)) {
    return describe("지난달", lastMonth);
  }

  if (/이번달|이달/.test(compact)) {
    return describe("이번 달", thisMonth);
  }

  if (/어제/.test(compact)) {
    return describe("어제", yesterday);
  }

  if (/지난주|저번주/.test(compact)) {
    return describe("지난주", lastWeek);
  }

  if (/전체|총지출|지금까지|모두/.test(compact)) {
    return describe("전체", expenses);
  }

  return [
    `전체 지출은 ${formatWon(sumAmount(expenses))}입니다.`,
    `이번 달 지출은 ${formatWon(sumAmount(thisMonth))}입니다.`,
    `지난달 지출은 ${formatWon(sumAmount(lastMonth))}입니다.`,
  ].join(" ");
}

// 사용 가능한 모델을 순서대로 호출하고, JSON이 아니면 다음 모델을 시도합니다.
async function generateJsonWithFallback(
  buildModel: (modelName: string) => ReturnType<GoogleGenerativeAI["getGenerativeModel"]>,
  prompt: string,
) {
  let lastError: unknown;

  for (const modelName of MODEL_CANDIDATES) {
    try {
      const model = buildModel(modelName);
      const result = await model.generateContent(prompt);
      const text = result.response.text();
      JSON.parse(parseJsonText(text));
      return text;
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
    { timeout: 12000 },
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
        `지난달은 ${dates.lastMonthStart}부터 ${dates.lastMonthEnd}까지입니다.`,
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
    { timeout: 12000 },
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

  try {
    const text = await generateJsonWithFallback(
      (modelName) => createQuestionModel(modelName, input.today),
      prompt,
    );
    const parsed = JSON.parse(parseJsonText(text)) as { reply?: unknown };

    if (typeof parsed.reply === "string" && parsed.reply.trim()) {
      return parsed.reply.trim();
    }
  } catch (error) {
    // 실제 원인은 서버 로그에만 남기고, 사용자에게는 계산된 통계로 답합니다.
    console.error(
      "통계 답변용 Gemini 호출 실패:",
      error instanceof Error ? error.message : "unknown",
    );
  }

  return buildComputedStatsReply(input.message, input.expenses, input.today);
}
