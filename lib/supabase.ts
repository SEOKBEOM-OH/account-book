import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error("Supabase URL 또는 API 키가 .env.local에 없습니다.");
}

/** 브라우저에서 expenses 테이블을 읽고 쓰는 공용 클라이언트 */
export const supabase = createClient(supabaseUrl, supabaseKey);
