import { revalidatePath } from "next/cache";
import { classifyChatMessage } from "@/lib/chat-intent";
import {
  answerExpenseQuestion,
  askLedgerAssistant,
  type ChatTurn,
} from "@/lib/gemini";
import {
  classifyCategoryByKeywords,
  normalizeCategory,
} from "@/lib/categories";
import { getExpenses, insertExpense, isValidExpenseDate } from "@/lib/expenses";

// Gemini 응답을 기다릴 수 있도록 이 API의 실행 시간을 넉넉히 둡니다.
export const maxDuration = 60;

// 한국 날짜 기준으로 오늘 날짜를 YYYY-MM-DD 형식으로 만듭니다.
function getTodayInKorea() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
  }).format(new Date());
}

// 2026-12-30 을 12월 30일처럼 읽기 쉽게 바꿉니다.
function formatKoreanDate(date: string) {
  const [, month, day] = date.split("-");
  return `${Number(month)}월 ${Number(day)}일`;
}

// 추출한 값이 저장 가능한지 확인합니다.
function canSaveExpense(input: {
  date: string | null;
  amount: number | null;
  description: string | null;
}) {
  return Boolean(
    input.date &&
      isValidExpenseDate(input.date) &&
      input.amount &&
      Number.isInteger(input.amount) &&
      input.amount > 0 &&
      input.description,
  );
}

// 채팅 메시지를 받아 Gemini로 분석하고, 가능하면 지출을 저장합니다.
export async function POST(request: Request) {
  let body: {
    message?: unknown;
    history?: unknown;
  };

  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "요청 형식이 올바르지 않습니다." },
      { status: 400 },
    );
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  const history = Array.isArray(body.history)
    ? body.history.filter((turn): turn is ChatTurn => {
        if (!turn || typeof turn !== "object") {
          return false;
        }

        const item = turn as Partial<ChatTurn>;
        return (
          (item.role === "user" || item.role === "model") &&
          typeof item.text === "string"
        );
      })
    : [];

  if (!message) {
    return Response.json({ error: "메시지를 입력해 주세요." }, { status: 400 });
  }

  if (message.length > 500) {
    return Response.json(
      { error: "메시지는 500자 안으로 입력해 주세요." },
      { status: 400 },
    );
  }

  let expenses;

  try {
    expenses = await getExpenses();
  } catch {
    return Response.json(
      { error: "지출 내역을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." },
      { status: 500 },
    );
  }

  const today = getTodayInKorea();
  const messageType = classifyChatMessage(message);

  // 질문이면 전체 지출을 Gemini에게 넘겨 분석한 답을 돌려줍니다.
  if (messageType === "question") {
    try {
      const reply = await answerExpenseQuestion({
        today,
        expenses,
        history,
        message,
      });

      return Response.json({
        reply,
        expense: null,
        expenses,
      });
    } catch (error) {
      console.error(
        "통계 답변 생성 실패:",
        error instanceof Error ? error.message : "unknown",
      );
      return Response.json(
        {
          error:
            "지금은 통계 답변을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.",
        },
        { status: 502 },
      );
    }
  }

  let assistantResult;

  try {
    // GEMINI_API_KEY로 Gemini를 호출해 날짜, 금액, 내용을 추출합니다.
    assistantResult = await askLedgerAssistant({
      today,
      expenses,
      history,
      message,
    });
  } catch (error) {
    console.error(
      "AI 답변 생성 실패:",
      error instanceof Error ? error.message : "unknown",
    );
    return Response.json(
      {
        error:
          "지금은 AI 답변을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.",
      },
      { status: 502 },
    );
  }

  const extracted = {
    date: assistantResult.date,
    amount: assistantResult.amount,
    description: assistantResult.description,
    category: assistantResult.category
      ? normalizeCategory(assistantResult.category)
      : assistantResult.description
        ? classifyCategoryByKeywords(assistantResult.description)
        : "기타",
  };

  // 날짜, 금액, 내용이 모두 있으면 intent 문구와 상관없이 저장합니다.
  if (!canSaveExpense(extracted)) {
    return Response.json({
      reply:
        assistantResult.reply ||
        "날짜나 금액을 파악하지 못했어요. 예: 오늘 점심 15000원",
      expense: extracted,
      expenses,
    });
  }

  const saveResult = await insertExpense({
    date: extracted.date as string,
    amount: extracted.amount as number,
    description: extracted.description as string,
    category: extracted.category,
  });

  if (saveResult.error) {
    return Response.json(
      {
        error: saveResult.error,
        expense: extracted,
        expenses,
      },
      { status: 500 },
    );
  }

  // 저장 직후 첫 화면이 새 목록을 다시 불러오게 합니다.
  revalidatePath("/");
  expenses = await getExpenses();

  const savedExpense = {
    date: extracted.date as string,
    amount: extracted.amount as number,
    description: extracted.description as string,
    category: extracted.category,
  };

  return Response.json({
    reply: `${formatKoreanDate(savedExpense.date)} ${savedExpense.description} ${savedExpense.amount.toLocaleString("ko-KR")}원을 ${savedExpense.category}${savedExpense.category === "교통" || savedExpense.category === "쇼핑" ? "으로" : "로"} 저장했어요!`,
    expense: savedExpense,
    expenses,
  });
}
