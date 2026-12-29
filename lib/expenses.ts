import { createSupabaseClient } from "@/lib/supabase";

// expenses 테이블에서 가져오는 지출 한 건의 형태입니다.
export type Expense = {
  id: number;
  created_at: string;
  date: string;
  amount: number;
  description: string;
};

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
