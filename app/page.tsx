import { Suspense } from "react";
import { connection } from "next/server";
import ChatApp from "./chat-app";
import { getExpenses } from "@/lib/expenses";

function ChatFallback() {
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col px-4 py-6">
      <p className="rounded-[22px] bg-white px-4 py-8 text-center text-sm text-[#6e6e73]">
        지출 내역을 불러오고 있습니다.
      </p>
    </div>
  );
}

async function AccountBookChat() {
  // 요청이 들어온 뒤에 최신 지출 목록을 불러옵니다.
  await connection();

  let expenses;

  try {
    expenses = await getExpenses();
  } catch {
    return (
      <p className="mx-auto mt-6 w-full max-w-3xl px-4 text-center text-sm text-[#6e6e73]">
        지출 내역을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
      </p>
    );
  }

  return <ChatApp expenses={expenses} />;
}

export default function Home() {
  return (
    <div className="flex h-dvh w-full flex-col bg-[#f5f5f7]">
      {/* 상단 제목: 채팅 화면에서도 항상 보이게 고정합니다. */}
      <header className="shrink-0 border-b border-black/5 bg-white/90 px-5 py-4 backdrop-blur">
        <div className="mx-auto w-full max-w-3xl">
          <h1 className="text-xl font-semibold tracking-tight text-[#1d1d1f] sm:text-2xl">
            AI 가계부 챗봇
          </h1>
          <p className="mt-1 text-sm text-[#6e6e73]">
            말이나 영수증으로 지출을 기록하고, 예산과 차트를 바로 확인하세요.
          </p>
        </div>
      </header>

      <Suspense fallback={<ChatFallback />}>
        <AccountBookChat />
      </Suspense>
    </div>
  );
}
