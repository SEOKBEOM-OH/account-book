import { revalidatePath } from "next/cache";
import { extractReceiptFromImage } from "@/lib/gemini";
import { getExpenses, insertExpense, isValidExpenseDate } from "@/lib/expenses";

export const maxDuration = 60;

// 한국 날짜 기준으로 오늘 날짜를 YYYY-MM-DD 형식으로 만듭니다.
function getTodayInKorea() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
  }).format(new Date());
}

const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

// 영수증 사진을 받아 Gemini Vision으로 금액, 날짜, 가게 이름을 읽고 저장합니다.
export async function POST(request: Request) {
  let body: {
    imageBase64?: unknown;
    mimeType?: unknown;
  };

  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "요청 형식이 올바르지 않습니다." },
      { status: 400 },
    );
  }

  const imageBase64 =
    typeof body.imageBase64 === "string" ? body.imageBase64.trim() : "";
  const mimeType = typeof body.mimeType === "string" ? body.mimeType : "";

  if (!imageBase64 || !ALLOWED_MIME_TYPES.includes(mimeType)) {
    return Response.json(
      { error: "jpg, png, webp 영수증 사진을 올려 주세요." },
      { status: 400 },
    );
  }

  if (imageBase64.length > 4_000_000) {
    return Response.json(
      { error: "사진 용량이 너무 큽니다. 더 작은 사진으로 다시 시도해 주세요." },
      { status: 400 },
    );
  }

  let receipt;

  try {
    receipt = await extractReceiptFromImage({
      today: getTodayInKorea(),
      imageBase64,
      mimeType,
    });
  } catch (error) {
    console.error(
      "영수증 인식 실패:",
      error instanceof Error ? error.message : "unknown",
    );
    return Response.json(
      { error: "영수증을 읽지 못했습니다. 잠시 후 다시 시도해 주세요." },
      { status: 502 },
    );
  }

  if (!receipt.amount || !receipt.store) {
    return Response.json(
      {
        error: "영수증에서 금액이나 가게 이름을 찾지 못했어요. 더 선명한 사진으로 다시 올려 주세요.",
        receipt,
      },
      { status: 422 },
    );
  }

  const date =
    receipt.date && isValidExpenseDate(receipt.date)
      ? receipt.date
      : getTodayInKorea();

  const saveResult = await insertExpense({
    date,
    amount: receipt.amount,
    description: receipt.store,
    category: receipt.category ?? "기타",
  });

  if (saveResult.error) {
    return Response.json({ error: saveResult.error, receipt }, { status: 500 });
  }

  revalidatePath("/");
  const expenses = await getExpenses();

  return Response.json({
    reply: `${receipt.store} 영수증에서 ${receipt.amount.toLocaleString("ko-KR")}원을 읽어 ${receipt.category ?? "기타"}${(receipt.category ?? "기타") === "교통" || (receipt.category ?? "기타") === "쇼핑" ? "으로" : "로"} 저장했어요!`,
    receipt: { ...receipt, date },
    expenses,
  });
}
