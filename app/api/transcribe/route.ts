import { transcribeSpeechAudio } from "@/lib/gemini";

export const maxDuration = 60;

const ALLOWED_MIME_TYPES = ["audio/wav", "audio/wave", "audio/x-wav", "audio/webm", "audio/ogg", "audio/mpeg", "audio/mp4"];

// 브라우저에서 녹음한 음성을 받아 Gemini가 한국어 문장으로 바꿉니다.
export async function POST(request: Request) {
  let body: {
    audioBase64?: unknown;
    mimeType?: unknown;
  };

  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "요청 형식이 올바르지 않습니다." },
      { status: 400 },
    );
  }

  const audioBase64 =
    typeof body.audioBase64 === "string" ? body.audioBase64.trim() : "";
  const mimeType = typeof body.mimeType === "string" ? body.mimeType : "";

  if (!audioBase64 || !ALLOWED_MIME_TYPES.includes(mimeType)) {
    return Response.json(
      { error: "녹음된 음성을 다시 보내 주세요." },
      { status: 400 },
    );
  }

  if (audioBase64.length > 6_000_000) {
    return Response.json(
      { error: "녹음이 너무 깁니다. 짧게 다시 말씀해 주세요." },
      { status: 400 },
    );
  }

  try {
    const transcript = await transcribeSpeechAudio({
      audioBase64,
      mimeType: mimeType === "audio/wave" || mimeType === "audio/x-wav" ? "audio/wav" : mimeType,
    });

    if (!transcript) {
      return Response.json(
        { error: "말씀을 알아듣지 못했어요. 다시 한번 말씀해 주세요." },
        { status: 422 },
      );
    }

    return Response.json({ transcript });
  } catch (error) {
    console.error(
      "음성 받아적기 실패:",
      error instanceof Error ? error.message : "unknown",
    );
    return Response.json(
      { error: "음성을 글자로 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요." },
      { status: 502 },
    );
  }
}
