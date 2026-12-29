"use client";

import { FormEvent, useMemo, useState } from "react";
import { createExpense } from "./actions";
import type { Expense } from "@/lib/expenses";

// 금액 숫자만 천 단위로 표시합니다.
function formatAmount(amount: number) {
  return amount.toLocaleString("ko-KR");
}

type AccountBookFormProps = {
  expenses: Expense[];
  today: string;
};

// 테두리 없이 배경색만으로 입력 창을 구분합니다.
const inputClassName =
  "h-14 w-full rounded-2xl bg-[#f5f5f7] px-4 text-lg text-[#1d1d1f] outline-none transition placeholder:text-[#86868b] focus:bg-[#ececef] sm:h-12 sm:text-base";

export default function AccountBookForm({
  expenses,
  today,
}: AccountBookFormProps) {
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const totalAmount = useMemo(
    () => expenses.reduce((sum, expense) => sum + expense.amount, 0),
    [expenses],
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavedMessage("");

    const parsedAmount = Number(amount.replaceAll(",", ""));

    if (!date) {
      setError("날짜를 입력해 주세요.");
      return;
    }

    if (!amount || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      setError("금액은 0보다 큰 숫자로 입력해 주세요.");
      return;
    }

    if (!description.trim()) {
      setError("내용을 입력해 주세요.");
      return;
    }

    setIsSaving(true);
    const result = await createExpense({
      date,
      amount: parsedAmount,
      description: description.trim(),
    });
    setIsSaving(false);

    if (result.error) {
      setError(result.error);
      return;
    }

    // 저장이 끝나면 입력 창을 비우고, 날짜는 오늘로 되돌립니다.
    setAmount("");
    setDescription("");
    setDate(today);
    setError("");
    setSavedMessage("지출 내역을 저장했습니다.");
  }

  return (
    <div className="flex w-full max-w-2xl flex-col gap-10 sm:gap-12">
      {/* 지출 입력 영역 */}
      <section className="rounded-[28px] bg-white px-5 py-8 sm:px-8 sm:py-10">
        <div className="mb-8">
          <p className="text-sm font-medium text-[#6e6e73]">지출 기록</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#1d1d1f]">
            오늘의 지출을 남겨 보세요
          </h2>
        </div>

        {/* 모바일에서는 입력 창 사이 간격을 더 넓게 둡니다. */}
        <form className="flex flex-col gap-6 sm:gap-5" onSubmit={handleSubmit}>
          <label className="flex flex-col gap-3 sm:gap-2">
            <span className="text-base font-medium text-[#1d1d1f] sm:text-sm">
              날짜
            </span>
            <input
              type="date"
              name="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className={inputClassName}
            />
          </label>

          <label className="flex flex-col gap-3 sm:gap-2">
            <span className="text-base font-medium text-[#1d1d1f] sm:text-sm">
              금액
            </span>
            <input
              type="number"
              name="amount"
              min="1"
              step="1"
              inputMode="numeric"
              placeholder="예: 12000"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className={`${inputClassName} amount`}
            />
          </label>

          <label className="flex flex-col gap-3 sm:gap-2">
            <span className="text-base font-medium text-[#1d1d1f] sm:text-sm">
              내용
            </span>
            <input
              type="text"
              name="description"
              placeholder="예: 점심 식사"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className={inputClassName}
            />
          </label>

          {error ? (
            <p className="text-base text-[#1d1d1f] sm:text-sm">{error}</p>
          ) : null}

          {savedMessage ? (
            <p className="text-base text-[#0071e3] sm:text-sm">{savedMessage}</p>
          ) : null}

          <button
            type="submit"
            disabled={isSaving}
            className="mt-2 h-14 w-full rounded-full bg-[#0071e3] text-lg font-medium text-white transition hover:bg-[#0077ed] focus:outline-none disabled:cursor-not-allowed disabled:bg-[#99c6f3] sm:h-12 sm:text-base"
          >
            {isSaving ? "저장 중..." : "저장하기"}
          </button>
        </form>
      </section>

      {/* 저장된 지출 목록 */}
      <section className="px-1 sm:px-0">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-[#6e6e73]">저장 내역</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#1d1d1f]">
              최근 지출
            </h2>
          </div>
          <p className="text-sm text-[#6e6e73]">
            합계{" "}
            <span className="amount text-2xl font-medium text-[#1d1d1f] sm:text-xl">
              {formatAmount(totalAmount)}
            </span>
            <span className="ml-1">원</span>
          </p>
        </div>

        {expenses.length === 0 ? (
          <p className="rounded-[28px] bg-white px-5 py-10 text-center text-base text-[#6e6e73] sm:text-sm">
            아직 저장된 지출이 없습니다.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {expenses.map((expense) => (
              <li
                key={expense.id}
                className="flex items-center justify-between gap-4 rounded-[24px] bg-white px-5 py-5"
              >
                <div className="min-w-0">
                  <p className="truncate text-lg font-medium text-[#1d1d1f] sm:text-base">
                    {expense.description}
                  </p>
                  <p className="mt-1 text-base text-[#6e6e73] sm:text-sm">
                    {expense.date}
                  </p>
                </div>
                <p className="shrink-0 text-right">
                  <span className="amount text-2xl font-medium text-[#1d1d1f] sm:text-xl">
                    {formatAmount(expense.amount)}
                  </span>
                  <span className="ml-1 text-sm text-[#6e6e73]">원</span>
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
