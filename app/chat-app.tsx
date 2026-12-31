"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import type { ChatTurn } from "@/lib/gemini";
import type { Expense } from "@/lib/expenses";

type ChatMessage = ChatTurn & {
  id: string;
  time: string;
};

type ChatAppProps = {
  expenses: Expense[];
};

// 금액 숫자만 천 단위로 표시합니다.
function formatAmount(amount: number) {
  return amount.toLocaleString("ko-KR");
}

// 말풍선 옆에 보여 줄 현재 시각입니다.
function formatTime(date = new Date()) {
  return date.toLocaleTimeString("ko-KR", {
    hour: "numeric",
    minute: "2-digit",
  });
}

// 화면에서만 쓰는 메시지 번호를 만듭니다.
function createMessageId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export default function ChatApp({ expenses }: ChatAppProps) {
  const [savedExpenses, setSavedExpenses] = useState(expenses);
  const [draft, setDraft] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "model",
      text: "안녕하세요. 지출을 말해 주시면 기록하고, 궁금한 통계도 답해 드릴게요. 예: 이번 달 총 지출이 얼마야?",
      // 첫 인사는 서버와 브라우저가 같은 화면을 그리도록 시각을 비워 둡니다.
      time: "",
    },
  ]);
  const messageEndRef = useRef<HTMLDivElement>(null);

  const totalAmount = useMemo(
    () => savedExpenses.reduce((sum, expense) => sum + expense.amount, 0),
    [savedExpenses],
  );

  // 새 메시지가 오면 대화 창을 맨 아래로 내립니다.
  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isSending]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const message = draft.trim();
    if (!message || isSending) {
      return;
    }

    const userMessage: ChatMessage = {
      id: createMessageId(),
      role: "user",
      text: message,
      time: formatTime(),
    };

    // 보내기 전 대화를 서버에 함께 넘겨, 앞 문맥을 기억하게 합니다.
    const history = messages.map(({ role, text }) => ({ role, text }));

    setMessages((current) => [...current, userMessage]);
    setDraft("");
    setIsSending(true);

    try {
      // 브라우저에서는 API 키를 쓰지 않고, 서버의 /api/chat 으로만 보냅니다.
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, history }),
      });
      const result = (await response.json()) as {
        error?: string;
        reply?: string;
        expenses?: Expense[];
      };

      setIsSending(false);

      if (!response.ok || result.error) {
        setMessages((current) => [
          ...current,
          {
            id: createMessageId(),
            role: "model",
            text:
              result.error ??
              "지금은 답변을 받지 못했습니다. 잠시 후 다시 시도해 주세요.",
            time: formatTime(),
          },
        ]);
        return;
      }

      if (result.expenses) {
        setSavedExpenses(result.expenses);
      }

      setMessages((current) => [
        ...current,
        {
          id: createMessageId(),
          role: "model",
          text: result.reply ?? "답변을 받지 못했습니다.",
          time: formatTime(),
        },
      ]);
    } catch {
      setIsSending(false);
      setMessages((current) => [
        ...current,
        {
          id: createMessageId(),
          role: "model",
          text: "서버와 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
          time: formatTime(),
        },
      ]);
    }
  }

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col">
      {/* 대화 창 위: 저장된 지출을 최신순 카드로 보여 줍니다. */}
      <section className="shrink-0 px-4 pb-3 pt-4 sm:px-5">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-[#6e6e73]">저장된 지출</p>
            <h2 className="mt-1 text-lg font-semibold tracking-tight text-[#1d1d1f]">
              최근 내역
            </h2>
          </div>
          <p className="text-sm text-[#6e6e73]">
            합계{" "}
            <span className="amount text-lg font-medium text-[#1d1d1f]">
              {formatAmount(totalAmount)}
            </span>
            원
          </p>
        </div>

        {savedExpenses.length === 0 ? (
          <p className="rounded-[22px] bg-white px-4 py-5 text-center text-sm text-[#6e6e73]">
            아직 저장된 지출이 없습니다.
          </p>
        ) : (
          <ul className="flex max-h-32 flex-col gap-2 overflow-y-auto pr-1 sm:max-h-36">
            {savedExpenses.map((expense) => (
              <li
                key={expense.id}
                className="flex items-center justify-between gap-3 rounded-[20px] bg-white px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-base font-medium text-[#1d1d1f]">
                    {expense.description}
                  </p>
                  <p className="mt-0.5 text-sm text-[#6e6e73]">{expense.date}</p>
                </div>
                <p className="shrink-0 text-right">
                  <span className="amount text-lg font-medium text-[#1d1d1f]">
                    {formatAmount(expense.amount)}
                  </span>
                  <span className="ml-1 text-sm text-[#6e6e73]">원</span>
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 가운데: 카카오톡처럼 스크롤되는 대화 영역입니다. */}
      <section className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5">
        <ul className="flex flex-col gap-3">
          {messages.map((message) => {
            const isUser = message.role === "user";

            return (
              <li
                key={message.id}
                className={`flex ${isUser ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`flex max-w-[82%] items-end gap-2 ${
                    isUser ? "flex-row-reverse" : "flex-row"
                  }`}
                >
                  {!isUser ? (
                    <span className="mb-5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1d1d1f] text-xs font-semibold text-white">
                      AI
                    </span>
                  ) : null}
                  <div
                    className={`flex flex-col ${
                      isUser ? "items-end" : "items-start"
                    }`}
                  >
                    <p
                      className={`whitespace-pre-wrap rounded-[22px] px-4 py-3 text-[1.02rem] leading-6 ${
                        isUser
                          ? "rounded-br-md bg-[#0071e3] text-white"
                          : "rounded-bl-md bg-white text-[#1d1d1f]"
                      }`}
                    >
                      {message.text}
                    </p>
                    {message.time ? (
                      <span className="mt-1 px-1 text-xs text-[#86868b]">
                        {message.time}
                      </span>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}

          {isSending ? (
            <li className="flex justify-start">
              <div className="flex items-end gap-2">
                <span className="mb-5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1d1d1f] text-xs font-semibold text-white">
                  AI
                </span>
                <p className="rounded-[22px] rounded-bl-md bg-white px-4 py-3 text-sm text-[#6e6e73]">
                  답변을 준비하고 있습니다.
                </p>
              </div>
            </li>
          ) : null}
        </ul>
        <div ref={messageEndRef} />
      </section>

      {/* 하단: 메시지 입력 창과 전송 버튼입니다. */}
      <form
        className="shrink-0 border-t border-black/5 bg-white px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4"
        onSubmit={handleSubmit}
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            name="message"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="예: 오늘 점심 12000원 또는 이번 달 얼마 썼어?"
            autoComplete="off"
            className="h-12 min-w-0 flex-1 rounded-full bg-[#f5f5f7] px-4 text-base text-[#1d1d1f] outline-none placeholder:text-[#86868b] focus:bg-[#ececef]"
          />
          <button
            type="submit"
            disabled={isSending || !draft.trim()}
            className="h-12 shrink-0 rounded-full bg-[#0071e3] px-5 text-base font-medium text-white transition hover:bg-[#0077ed] disabled:cursor-not-allowed disabled:bg-[#99c6f3]"
          >
            전송
          </button>
        </div>
      </form>
    </div>
  );
}
