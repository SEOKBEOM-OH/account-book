"use client";

import { FormEvent, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

/** expenses 테이블의 한 행. description이 화면의 "내용"입니다. */
type Expense = {
  id: number;
  created_at: string;
  date: string;
  amount: number;
  description: string;
};

/** 테두리 없이 연한 면으로만 입력칸을 구분합니다. 모바일에서는 더 높고 글씨가 큽니다. */
const fieldClassName =
  "h-14 w-full min-w-0 rounded-2xl bg-[#f5f5f7] px-4 text-lg text-[#1d1d1f] outline-none transition placeholder:text-[#86868b] focus:ring-2 focus:ring-[#0071e3]/30 sm:h-12 sm:rounded-xl sm:text-base";

/** 금액을 숫자와 원 단위로 바꿉니다. 예: 12000 → 12,000원 */
function formatWon(amount: number) {
  return `${new Intl.NumberFormat("ko-KR").format(amount)}원`;
}

/** 저장용 날짜 문자열을 "2026년 12월 25일"처럼 읽기 쉽게 바꿉니다. */
function formatDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date(year, month - 1, day));
}

export default function Home() {
  const [date, setDate] = useState("");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // 페이지가 열리면 저장된 지출을 가져옵니다. 방금 저장된 행이 맨 위에 오도록 생성 시각 내림차순입니다.
  useEffect(() => {
    let ignore = false;

    async function loadExpenses() {
      const { data, error: loadError } = await supabase
        .from("expenses")
        .select("id, created_at, date, amount, description")
        .order("created_at", { ascending: false });

      if (ignore) return;

      if (loadError) {
        setError("저장된 지출을 불러오지 못했습니다. 잠시 후 다시 열어 주세요.");
        setLoading(false);
        return;
      }

      setExpenses(data ?? []);
      setLoading(false);
    }

    void loadExpenses();

    return () => {
      ignore = true;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedDescription = description.trim();
    const parsedAmount = Number(amount);

    if (!date || !trimmedDescription || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("날짜, 금액, 내용을 모두 올바르게 입력해 주세요.");
      return;
    }

    setSaving(true);
    setError("");

    // insert 결과로 새 행을 받아, 다시 전체를 조회하지 않고 목록 맨 앞에 붙입니다.
    const { data, error: saveError } = await supabase
      .from("expenses")
      .insert({
        date,
        amount: Math.round(parsedAmount),
        description: trimmedDescription,
      })
      .select("id, created_at, date, amount, description")
      .single();

    setSaving(false);

    if (saveError || !data) {
      setError("저장하지 못했습니다. 입력 내용을 확인한 뒤 다시 눌러 주세요.");
      return;
    }

    setExpenses((current) => [data, ...current]);
    setDate("");
    setAmount("");
    setDescription("");
  }

  const total = expenses.reduce((sum, expense) => sum + expense.amount, 0);

  return (
    <div className="flex w-full flex-1 justify-center overflow-x-hidden bg-[#f5f5f7] px-5 py-12 text-[#1d1d1f] sm:px-8 sm:py-20">
      {/* 화면이 좁으면 가로를 채우고, 넓어지면 가운데에 여유 있게 둡니다. */}
      <main className="w-full max-w-xl">
        <header className="mb-12 sm:mb-16">
          <h1 className="break-keep text-5xl font-semibold tracking-tight text-[#1d1d1f] sm:text-5xl">
            나의 AI 가계부
          </h1>
          <p className="mt-4 max-w-md break-keep text-lg leading-8 text-[#6e6e73] sm:text-base sm:leading-7">
            오늘 쓴 돈을 날짜, 금액, 내용으로 남겨 두세요.
          </p>
        </header>

        <section className="rounded-[28px] bg-white px-5 py-7 sm:px-8 sm:py-9">
          <form className="flex flex-col gap-7 sm:gap-6" onSubmit={handleSubmit} noValidate>
            <div className="flex flex-col gap-3">
              <label htmlFor="expense-date" className="text-base font-medium text-[#1d1d1f] sm:text-sm">
                날짜
              </label>
              <input
                id="expense-date"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className={fieldClassName}
              />
            </div>

            <div className="flex flex-col gap-3">
              <label htmlFor="expense-amount" className="text-base font-medium text-[#1d1d1f] sm:text-sm">
                금액
              </label>
              <input
                id="expense-amount"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                placeholder="0"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className={`${fieldClassName} font-mono tabular-nums`}
              />
            </div>

            <div className="flex flex-col gap-3">
              <label htmlFor="expense-memo" className="text-base font-medium text-[#1d1d1f] sm:text-sm">
                내용
              </label>
              <input
                id="expense-memo"
                type="text"
                placeholder="예: 점심 식사"
                maxLength={80}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className={fieldClassName}
              />
            </div>

            {error ? (
              <p role="alert" className="text-base leading-6 text-[#1d1d1f] sm:text-sm">
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={saving}
              className="mt-1 h-14 w-full rounded-2xl bg-[#0071e3] text-lg font-medium text-white transition hover:bg-[#0066cc] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3] disabled:cursor-not-allowed disabled:bg-[#0071e3]/40 sm:h-12 sm:rounded-xl sm:text-base"
            >
              {saving ? "저장 중..." : "저장하기"}
            </button>
          </form>
        </section>

        <section className="mt-14 sm:mt-16">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-xl">저장된 지출</h2>
            <p className="font-mono text-2xl font-medium tracking-tight text-[#0071e3] tabular-nums sm:text-xl">
              {formatWon(total)}
            </p>
          </div>

          {loading ? (
            <p className="rounded-[24px] bg-[#ececf0] px-5 py-10 text-center text-base text-[#6e6e73] sm:text-sm">
              지출 내역을 불러오는 중입니다.
            </p>
          ) : expenses.length === 0 ? (
            <p className="rounded-[24px] bg-[#ececf0] px-5 py-10 text-center text-base text-[#6e6e73] sm:text-sm">
              아직 저장된 지출이 없습니다.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {expenses.map((expense) => (
                <li
                  key={expense.id}
                  className="flex flex-col gap-3 rounded-[24px] bg-[#ececf0] px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
                >
                  <div className="min-w-0">
                    <p className="break-words text-lg font-medium text-[#1d1d1f] sm:truncate sm:text-base">
                      {expense.description}
                    </p>
                    <p className="mt-1 text-base text-[#6e6e73] sm:text-sm">{formatDate(expense.date)}</p>
                  </div>
                  <p className="shrink-0 font-mono text-2xl font-medium tracking-tight text-[#1d1d1f] tabular-nums sm:text-xl">
                    {formatWon(expense.amount)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
