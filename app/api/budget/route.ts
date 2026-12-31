import {
  getMonthlyBudget,
  isValidBudgetMonth,
  saveMonthlyBudget,
} from "@/lib/budget";

// 이번 달 예산을 불러옵니다.
export async function GET(request: Request) {
  const month = new URL(request.url).searchParams.get("month") ?? "";

  if (!isValidBudgetMonth(month)) {
    return Response.json({ error: "예산 월을 다시 확인해 주세요." }, { status: 400 });
  }

  const result = await getMonthlyBudget(month);
  return Response.json(result);
}

// 이번 달 예산을 저장합니다.
export async function POST(request: Request) {
  let body: { month?: unknown; amount?: unknown };

  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "요청 형식이 올바르지 않습니다." },
      { status: 400 },
    );
  }

  const month = typeof body.month === "string" ? body.month : "";
  const amount =
    typeof body.amount === "number" ? Math.round(body.amount) : Number.NaN;
  const result = await saveMonthlyBudget(month, amount);

  // 테이블이 아직 없으면 화면이 브라우저에 저장하도록 성공처럼 돌려줍니다.
  if (!result.storedInDb) {
    return Response.json({
      amount,
      storedInDb: false,
    });
  }

  if (result.error) {
    return Response.json(result, { status: 400 });
  }

  return Response.json({ amount, storedInDb: true });
}
