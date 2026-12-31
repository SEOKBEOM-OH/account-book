-- Supabase SQL Editor에서 한 번 실행해 주세요.
-- 지출 카테고리 칼럼과 월 예산 테이블을 만듭니다.

alter table public.expenses
add column if not exists category text default '기타';

-- 이미 저장된 지출에도 내용에 맞는 카테고리를 채웁니다.
update public.expenses
set category = case
  when description ~* '점심|저녁|아침|커피|김밥|햄버거|밥|식|간식|장|편의점|배달|치킨|피자|빵|음료|바나나|과자|생수' then '식비'
  when description ~* '택시|지하철|버스|기차|주유|주차|교통|KTX|항공' then '교통'
  when description ~* '쇼핑|옷|신발|마트|쿠팡|백화점|구매' then '쇼핑'
  when description ~* '영화|공연|도서|책|전시|콘서트|게임|문화' then '문화'
  else '기타'
end
where category is null or category = '기타';

create table if not exists public.budgets (
  month text primary key,
  amount integer not null check (amount > 0)
);

alter table public.budgets enable row level security;

drop policy if exists "budgets_select_all" on public.budgets;
drop policy if exists "budgets_insert_all" on public.budgets;
drop policy if exists "budgets_update_all" on public.budgets;

create policy "budgets_select_all"
on public.budgets
for select
to anon, authenticated
using (true);

create policy "budgets_insert_all"
on public.budgets
for insert
to anon, authenticated
with check (true);

create policy "budgets_update_all"
on public.budgets
for update
to anon, authenticated
using (true)
with check (true);
