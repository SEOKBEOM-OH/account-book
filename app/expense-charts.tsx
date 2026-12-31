"use client";

import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CATEGORY_COLORS,
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
} from "@/lib/categories";
import type { Expense } from "@/lib/expenses";

type ExpenseChartsProps = {
  expenses: Expense[];
};

// 월별 합계와 카테고리 합계를 차트용 데이터로 바꿉니다.
function buildChartData(expenses: Expense[]) {
  const monthlyMap = new Map<string, number>();
  const categoryMap = new Map<ExpenseCategory, number>(
    EXPENSE_CATEGORIES.map((category) => [category, 0]),
  );

  for (const expense of expenses) {
    const month = expense.date.slice(0, 7);
    monthlyMap.set(month, (monthlyMap.get(month) ?? 0) + expense.amount);
    categoryMap.set(
      expense.category,
      (categoryMap.get(expense.category) ?? 0) + expense.amount,
    );
  }

  const monthly = [...monthlyMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, amount]) => ({
      month: `${Number(month.slice(5))}월`,
      amount,
    }));

  const categories = EXPENSE_CATEGORIES.map((category) => ({
    name: category,
    amount: categoryMap.get(category) ?? 0,
  })).filter((item) => item.amount > 0);

  return { monthly, categories };
}

export default function ExpenseCharts({ expenses }: ExpenseChartsProps) {
  const { monthly, categories } = buildChartData(expenses);

  if (expenses.length === 0) {
    return (
      <p className="rounded-[22px] bg-white px-4 py-5 text-center text-sm text-[#6e6e73]">
        차트로 보여 줄 지출이 아직 없습니다.
      </p>
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-[22px] bg-white px-3 py-3">
        <p className="mb-2 px-1 text-sm font-medium text-[#6e6e73]">월별 총 지출</p>
        <div className="h-44">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthly}>
              <XAxis dataKey="month" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 11 }} width={48} />
              <Tooltip
                formatter={(value) =>
                  `${Number(value ?? 0).toLocaleString("ko-KR")}원`
                }
              />
              <Bar dataKey="amount" fill="#0071e3" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="rounded-[22px] bg-white px-3 py-3">
        <p className="mb-2 px-1 text-sm font-medium text-[#6e6e73]">카테고리별 지출</p>
        <div className="h-44">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={categories}
                dataKey="amount"
                nameKey="name"
                innerRadius={36}
                outerRadius={62}
                paddingAngle={2}
              >
                {categories.map((item) => (
                  <Cell
                    key={item.name}
                    fill={CATEGORY_COLORS[item.name as ExpenseCategory]}
                  />
                ))}
              </Pie>
              <Tooltip
                formatter={(value) =>
                  `${Number(value ?? 0).toLocaleString("ko-KR")}원`
                }
              />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-1 flex flex-wrap gap-2 px-1">
          {categories.map((item) => (
            <span key={item.name} className="text-xs text-[#6e6e73]">
              <span
                className="mr-1 inline-block h-2 w-2 rounded-full"
                style={{
                  backgroundColor: CATEGORY_COLORS[item.name as ExpenseCategory],
                }}
              />
              {item.name}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
