// 메시지에 실제 지출 금액이 들어 있는지 확인합니다.
export function hasExpenseAmount(message: string) {
  return (
    /\d[\d,]*\s*원/.test(message) ||
    /\d+\s*만\s*원?/.test(message) ||
    /\d+\s*천\s*원?/.test(message) ||
    /\d{3,}/.test(message)
  );
}

// 얼마, 뭐, 어떻게처럼 묻는 말인지 확인합니다.
export function hasQuestionCue(message: string) {
  return /얼마|뭐|무엇|어떻게|언제|몇|어느|\?|더라|나요|까요/.test(message);
}

// 금액이 있으면 지출 입력, 의문사가 있으면 질문으로 봅니다.
export function classifyChatMessage(message: string): "save" | "question" | "unknown" {
  const isQuestion = hasQuestionCue(message);
  const isExpense = hasExpenseAmount(message);

  // "이번 달 얼마야?"처럼 묻는 말이 있으면 질문으로 처리합니다.
  if (isQuestion && !isExpense) {
    return "question";
  }

  // "오늘 점심 15000원"처럼 금액이 있으면 지출 입력으로 처리합니다.
  if (isExpense) {
    return "save";
  }

  if (isQuestion) {
    return "question";
  }

  return "unknown";
}
