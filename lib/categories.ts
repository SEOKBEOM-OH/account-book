// 가계부에서 쓰는 지출 카테고리입니다.
export const EXPENSE_CATEGORIES = [
  "식비",
  "교통",
  "쇼핑",
  "문화",
  "기타",
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

// 카테고리별 차트 색입니다.
export const CATEGORY_COLORS: Record<ExpenseCategory, string> = {
  식비: "#0071e3",
  교통: "#34c759",
  쇼핑: "#ff9f0a",
  문화: "#af52de",
  기타: "#8e8e93",
};

// 받은 값이 허용된 카테고리인지 확인합니다.
export function isExpenseCategory(value: unknown): value is ExpenseCategory {
  return (
    typeof value === "string" &&
    EXPENSE_CATEGORIES.includes(value as ExpenseCategory)
  );
}

// 알 수 없는 값은 기타로 맞춥니다.
export function normalizeCategory(value: unknown): ExpenseCategory {
  return isExpenseCategory(value) ? value : "기타";
}

// Gemini를 쓰기 어려울 때 내용만 보고 카테고리를 나눕니다.
export function classifyCategoryByKeywords(description: string): ExpenseCategory {
  const text = description.replace(/\s/g, "");

  if (/점심|저녁|아침|커피|김밥|햄버거|밥|식|간식|장|편의점|배달|치킨|피자|빵|음료|바나나|과자|생수/.test(text)) {
    return "식비";
  }

  if (/택시|지하철|버스|기차|주유|주차|교통|KTX|항공/.test(text)) {
    return "교통";
  }

  if (/쇼핑|옷|신발|마트|쿠팡|백화점|구매/.test(text)) {
    return "쇼핑";
  }

  if (/영화|공연|도서|책|전시|콘서트|게임|문화/.test(text)) {
    return "문화";
  }

  return "기타";
}
