import { createSupabaseClient } from "@/lib/supabase";

// expenses 테이블에서 가져오는 지출 한 건의 형태입니다.
export type Expense = {
  id: number;
  created_at: string;
  date: string;
  amount: number;
  description: string;
};

// 날짜가 YYYY-MM-DD 형식이고 실제 달력 날짜인지 확인합니다.
export function isValidExpenseDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }

  const parsed = new Date(`${date}T00:00:00+09:00`);
  return !Number.isNaN(parsed.getTime());
}

// 확인된 지출 한 건을 expenses 테이블에 저장합니다.
export async function insertExpense(input: {
  date: string;
  amount: number;
  description: string;
}) {
  const date = input.date.trim();
  const description = input.description.trim();
  const amount = input.amount;

  if (!isValidExpenseDate(date)) {
    return { error: "날짜를 다시 확인해 주세요." };
  }

  if (!Number.isInteger(amount) || amount <= 0) {
    return { error: "금액은 0보다 큰 정수로 입력해 주세요." };
  }

  if (!description) {
    return { error: "내용을 입력해 주세요." };
  }

  const supabase = createSupabaseClient();
  const { error } = await supabase.from("expenses").insert({
    date,
    amount,
    description,
  });

  if (error) {
    return { error: "지출 내역을 저장하지 못했습니다." };
  }

  return { success: true };
}

// 페이지를 열 때 기존 지출을 최신순으로 불러옵니다.
export async function getExpenses(): Promise<Expense[]> {
  const supabase = createSupabaseClient();
  const { data, error } = await supabase
    .from("expenses")
    .select("id, created_at, date, amount, description")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (error) {
    throw new Error("지출 내역을 불러오지 못했습니다.");
  }

  return data ?? [];
}
