import { Suspense } from "react";
import { connection } from "next/server";
import AccountBookForm from "./account-book-form";
import { getExpenses } from "@/lib/expenses";

function AccountBookFallback() {
  return (
    <div className="flex w-full max-w-2xl flex-col gap-10">
      <section className="rounded-[28px] bg-white px-5 py-8 sm:px-8 sm:py-10">
        <p className="text-sm font-medium text-[#6e6e73]">지출 기록</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#1d1d1f]">
          오늘의 지출을 남겨 보세요
        </h2>
        <p className="mt-8 text-base text-[#6e6e73]">
          지출 내역을 불러오고 있습니다.
        </p>
      </section>
    </div>
  );
}

// 한국 날짜 기준으로 오늘 날짜를 YYYY-MM-DD 형식으로 만듭니다.
function getTodayInKorea() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
  }).format(new Date());
}

async function AccountBookSection() {
  // 요청이 들어온 뒤에 최신 지출 목록을 불러옵니다.
  await connection();

  let expenses;

  try {
    expenses = await getExpenses();
  } catch {
    return (
      <p className="w-full max-w-2xl rounded-[28px] bg-white px-5 py-10 text-center text-base text-[#6e6e73] sm:px-8">
        지출 내역을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
      </p>
    );
  }

  return <AccountBookForm expenses={expenses} today={getTodayInKorea()} />;
}

export default function Home() {
  return (
    <div className="flex min-h-full w-full flex-1 flex-col bg-[#f5f5f7]">
      {/* 상단 제목: 장식 없이 타이포그래피로만 구성합니다. */}
      <header className="mx-auto w-full max-w-2xl px-5 pb-2 pt-12 sm:px-6 sm:pt-20">
        <p className="text-sm font-medium text-[#6e6e73]">나의 기록</p>
        <h1 className="mt-3 text-[2.15rem] font-semibold leading-tight tracking-tight text-[#1d1d1f] min-[400px]:text-5xl">
          나의 스마트 가계부
        </h1>
        <p className="mt-4 max-w-md text-lg leading-8 text-[#6e6e73] sm:text-base sm:leading-7">
          날짜, 금액, 내용을 입력하고 오늘의 지출을 간단하게 기록하세요.
        </p>
      </header>

      {/* 중앙 입력 영역: 화면 너비에 맞춰 카드가 줄어듭니다. */}
      <main className="mx-auto flex w-full max-w-2xl flex-1 items-start justify-center px-5 pb-16 pt-10 sm:px-6 sm:pb-24 sm:pt-12">
        <Suspense fallback={<AccountBookFallback />}>
          <AccountBookSection />
        </Suspense>
      </main>
    </div>
  );
}
