"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseClient } from "@/lib/supabase";

type CreateExpenseInput = {
  date: string;
  amount: number;
  description: string;
};

// 저장 버튼이 눌리면 expenses 테이블에 새 지출을 추가합니다.
export async function createExpense(input: CreateExpenseInput) {
  const date = input.date.trim();
  const description = input.description.trim();
  const amount = input.amount;

  if (!date) {
    return { error: "날짜를 입력해 주세요." };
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

  // 저장 직후 첫 화면이 새 목록을 다시 불러오게 합니다.
  revalidatePath("/");
  return { success: true };
}
