import { createSupabaseClient } from "@/lib/supabase";

// 이번 달 예산을 저장할 때 쓰는 YYYY-MM 형식인지 확인합니다.
export function isValidBudgetMonth(month: string) {
  return /^\d{4}-\d{2}$/.test(month);
}

// 월 예산을 불러옵니다. 테이블이 아직 없으면 null을 돌려 화면에서 이어서 처리합니다.
export async function getMonthlyBudget(month: string) {
  if (!isValidBudgetMonth(month)) {
    return { amount: null as number | null, storedInDb: false };
  }

  const supabase = createSupabaseClient();
  const { data, error } = await supabase
    .from("budgets")
    .select("amount")
    .eq("month", month)
    .maybeSingle();

  if (error) {
    return { amount: null as number | null, storedInDb: false };
  }

  return {
    amount: typeof data?.amount === "number" ? data.amount : null,
    storedInDb: true,
  };
}

// 월 예산을 저장합니다. 테이블이 없으면 실패를 알려 브라우저 저장으로 넘깁니다.
export async function saveMonthlyBudget(month: string, amount: number) {
  if (!isValidBudgetMonth(month)) {
    return { error: "예산 월을 다시 확인해 주세요.", storedInDb: false };
  }

  if (!Number.isInteger(amount) || amount <= 0) {
    return { error: "예산은 0보다 큰 정수로 입력해 주세요.", storedInDb: false };
  }

  const supabase = createSupabaseClient();
  const { error } = await supabase.from("budgets").upsert({ month, amount });

  if (error) {
    return { error: "예산을 서버에 저장하지 못했습니다.", storedInDb: false };
  }

  return { success: true, storedInDb: true };
}
