"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import ExpenseCharts from "@/app/expense-charts";
import {
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
} from "@/lib/categories";
import type { ChatTurn } from "@/lib/gemini";
import type { Expense } from "@/lib/expenses";

type ChatMessage = ChatTurn & {
  id: string;
  time: string;
};

type ChatAppProps = {
  expenses: Expense[];
};

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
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

// 한국 날짜 기준으로 이번 달 YYYY-MM을 구합니다.
function getCurrentMonth() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
  })
    .format(new Date())
    .slice(0, 7);
}

// 브라우저가 음성 인식을 지원하면 인식기를 만듭니다.
function createSpeechRecognition() {
  const speechWindow = window as Window & {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const SpeechRecognition =
    speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;

  return SpeechRecognition ? new SpeechRecognition() : null;
}

// 영수증 사진을 Gemini가 읽기 쉬운 JPEG로 줄입니다.
async function compressReceiptImage(file: File) {
  const bitmap = await createImageBitmap(file);
  const maxSize = 1280;
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("이미지를 준비하지 못했습니다.");
  }

  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  return dataUrl.split(",")[1] ?? "";
}

// 큰 음성 파일도 안전하게 base64 문자열로 바꿉니다.
function arrayBufferToBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";

  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }

  return btoa(binary);
}

// 스테레오 녹음을 한 줄짜리 소리로 합칩니다.
function mixToMono(audioBuffer: AudioBuffer) {
  if (audioBuffer.numberOfChannels === 1) {
    return audioBuffer.getChannelData(0);
  }

  const mixed = new Float32Array(audioBuffer.length);
  for (let channel = 0; channel < audioBuffer.numberOfChannels; channel += 1) {
    const data = audioBuffer.getChannelData(channel);
    for (let index = 0; index < data.length; index += 1) {
      mixed[index] += data[index] / audioBuffer.numberOfChannels;
    }
  }

  return mixed;
}

// Gemini가 읽기 쉬운 16비트 WAV로 바꿉니다.
function encodeWav(audioBuffer: AudioBuffer) {
  const samples = mixToMono(audioBuffer);
  const wavBuffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(wavBuffer);

  function writeString(offset: number, value: string) {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index));
    }
  }

  writeString(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, audioBuffer.sampleRate, true);
  view.setUint32(28, audioBuffer.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index] ?? 0));
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    offset += 2;
  }

  return wavBuffer;
}

// 브라우저 녹음 파일을 WAV base64로 변환합니다.
async function blobToWavBase64(blob: Blob) {
  const audioContext = new AudioContext();
  const decoded = await audioContext.decodeAudioData(await blob.arrayBuffer());
  const wavBuffer = encodeWav(decoded);
  await audioContext.close();
  return arrayBufferToBase64(wavBuffer);
}

// 녹음이 거의 무음인지 확인합니다. 이어폰만 꽂혀 있으면 잭 마이크가 이렇게 됩니다.
function isMostlySilent(audioBuffer: AudioBuffer) {
  const samples = mixToMono(audioBuffer);
  let peak = 0;

  for (let index = 0; index < samples.length; index += 1) {
    peak = Math.max(peak, Math.abs(samples[index] ?? 0));
  }

  return peak < 0.02;
}

// 짧은 시간 동안 마이크 소리 크기를 재서, 실제로 소리가 들어오는 장치를 고릅니다.
async function measureMicPeak(deviceId: string) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: { exact: deviceId },
      echoCancellation: true,
      noiseSuppression: true,
    },
  });
  const audioContext = new AudioContext();
  const source = audioContext.createMediaStreamSource(stream);
  const analyser = audioContext.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);
  const data = new Uint8Array(analyser.fftSize);
  let peak = 0;
  const started = Date.now();

  while (Date.now() - started < 350) {
    analyser.getByteTimeDomainData(data);
    for (const value of data) {
      peak = Math.max(peak, Math.abs(value - 128));
    }
    await new Promise((resolve) => window.setTimeout(resolve, 40));
  }

  stream.getTracks().forEach((track) => track.stop());
  await audioContext.close();
  return peak;
}

// 이어폰을 꽂으면 기본 마이크가 소리 없는 잭 마이크로 바뀌는 경우가 있어, 더 잘 들리는 마이크를 고릅니다.
async function chooseWorkingMicrophone() {
  const warmup = await navigator.mediaDevices.getUserMedia({ audio: true });
  const defaultLabel = warmup.getAudioTracks()[0]?.label ?? "";
  warmup.getTracks().forEach((track) => track.stop());

  const devices = await navigator.mediaDevices.enumerateDevices();
  const inputs = devices.filter(
    (device) =>
      device.kind === "audioinput" &&
      device.deviceId !== "default" &&
      device.deviceId !== "communications",
  );
  const headphonesConnected = devices.some(
    (device) =>
      device.kind === "audiooutput" &&
      /headphone|headset|airpods|이어폰/i.test(device.label),
  );
  const builtInMic = inputs.find((device) =>
    /array|디지털 마이크|built-in|internal/i.test(device.label),
  );

  if (inputs.length === 0) {
    return { deviceId: "", label: defaultLabel, forceRecording: false };
  }

  // 이어폰만 꽂혀 있으면 기본 잭 마이크가 무음인 경우가 많아, 노트북 내장 마이크를 우선합니다.
  if (headphonesConnected && builtInMic) {
    return {
      deviceId: builtInMic.deviceId,
      label: builtInMic.label,
      forceRecording: true,
    };
  }

  let best = {
    deviceId: inputs[0]?.deviceId ?? "",
    label: inputs[0]?.label ?? defaultLabel,
    peak: -1,
  };

  for (const device of inputs) {
    try {
      const peak = await measureMicPeak(device.deviceId);
      if (peak > best.peak) {
        best = { deviceId: device.deviceId, label: device.label, peak };
      }
    } catch {
      // 사용할 수 없는 마이크는 건너뜁니다.
    }
  }

  const defaultDeviceLabel = defaultLabel.replace(/^Default - /, "");
  const choseDifferentMic =
    Boolean(best.deviceId) && best.label !== defaultDeviceLabel;

  return {
    deviceId: best.deviceId,
    label: best.label || defaultLabel,
    // 기본 마이크가 아닌 장치를 골랐다면 Web Speech API 대신 직접 녹음합니다.
    forceRecording: choseDifferentMic,
  };
}

export default function ChatApp({ expenses }: ChatAppProps) {
  const [savedExpenses, setSavedExpenses] = useState(expenses);
  const [draft, setDraft] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [listeningHint, setListeningHint] = useState(
    "듣고 있습니다. 말씀이 끝나면 중지를 눌러 주세요.",
  );
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | "전체">(
    "전체",
  );
  const [viewMode, setViewMode] = useState<"chat" | "stats">("chat");
  const [budgetInput, setBudgetInput] = useState("");
  const [budgetAmount, setBudgetAmount] = useState<number | null>(null);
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
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const fallbackRecordingRef = useRef(false);
  const micStartIdRef = useRef(0);
  const currentMonth = getCurrentMonth();

  const filteredExpenses = useMemo(
    () =>
      categoryFilter === "전체"
        ? savedExpenses
        : savedExpenses.filter((expense) => expense.category === categoryFilter),
    [savedExpenses, categoryFilter],
  );

  const totalAmount = useMemo(
    () => filteredExpenses.reduce((sum, expense) => sum + expense.amount, 0),
    [filteredExpenses],
  );

  const monthSpent = useMemo(
    () =>
      savedExpenses
        .filter((expense) => expense.date.startsWith(currentMonth))
        .reduce((sum, expense) => sum + expense.amount, 0),
    [savedExpenses, currentMonth],
  );

  const budgetRatio =
    budgetAmount && budgetAmount > 0 ? monthSpent / budgetAmount : 0;

  // 새 메시지가 오면 대화 창을 맨 아래로 내립니다.
  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isSending]);

  // 저장된 월 예산을 불러옵니다. 서버에 없으면 브라우저 저장값을 씁니다.
  useEffect(() => {
    const storageKey = `account-book-budget-${currentMonth}`;

    async function loadBudget() {
      try {
        const response = await fetch(`/api/budget?month=${currentMonth}`);
        const result = (await response.json()) as {
          amount?: number | null;
          storedInDb?: boolean;
        };

        if (result.storedInDb && result.amount) {
          setBudgetAmount(result.amount);
          setBudgetInput(String(result.amount));
          return;
        }
      } catch {
        // 서버 예산이 없으면 아래 브라우저 저장값을 확인합니다.
      }

      const saved = window.localStorage.getItem(storageKey);
      if (saved) {
        const amount = Number(saved);
        if (Number.isInteger(amount) && amount > 0) {
          setBudgetAmount(amount);
          setBudgetInput(String(amount));
        }
      }
    }

    void loadBudget();
  }, [currentMonth]);

  // 화면을 벗어날 때 마이크와 녹음을 정리합니다.
  useEffect(() => {
    return () => {
      recognitionRef.current?.abort?.();
      recognitionRef.current?.stop();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      if (recordingTimerRef.current !== null) {
        window.clearTimeout(recordingTimerRef.current);
      }
    };
  }, []);

  function pushModelMessage(text: string) {
    setMessages((current) => [
      ...current,
      {
        id: createMessageId(),
        role: "model",
        text,
        time: formatTime(),
      },
    ]);
  }

  async function sendMessage(rawMessage: string) {
    const message = rawMessage.trim();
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
        pushModelMessage(
          result.error ??
            "지금은 답변을 받지 못했습니다. 잠시 후 다시 시도해 주세요.",
        );
        return;
      }

      if (result.expenses) {
        setSavedExpenses(result.expenses);
      }

      pushModelMessage(result.reply ?? "답변을 받지 못했습니다.");
    } catch {
      setIsSending(false);
      pushModelMessage("서버와 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await sendMessage(draft);
  }

  function stopMediaTracks() {
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
  }

  function clearRecordingTimer() {
    if (recordingTimerRef.current !== null) {
      window.clearTimeout(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  }

  // 녹음이 끝나면 WAV로 바꿔 서버에 보내고, 받아 적은 문장을 Gemini에게 전달합니다.
  async function finishFallbackRecording() {
    fallbackRecordingRef.current = false;
    clearRecordingTimer();
    setIsListening(false);
    stopMediaTracks();

    const blob = new Blob(audioChunksRef.current, {
      type: mediaRecorderRef.current?.mimeType || "audio/webm",
    });
    audioChunksRef.current = [];
    mediaRecorderRef.current = null;

    if (blob.size < 1000) {
      pushModelMessage("말씀이 들리지 않았어요. 마이크를 다시 눌러 주세요.");
      return;
    }

    setIsSending(true);

    try {
      const audioContext = new AudioContext();
      const decoded = await audioContext.decodeAudioData(await blob.arrayBuffer());
      const silent = isMostlySilent(decoded);
      await audioContext.close();

      if (silent) {
        setIsSending(false);
        pushModelMessage(
          "마이크에 소리가 거의 들어오지 않았어요. 이어폰에 마이크가 없다면 노트북 쪽으로 말씀해 주세요.",
        );
        return;
      }

      const audioBase64 = await blobToWavBase64(blob);
      const response = await fetch("/api/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audioBase64,
          mimeType: "audio/wav",
        }),
      });
      const result = (await response.json()) as {
        error?: string;
        transcript?: string;
      };

      setIsSending(false);

      if (!response.ok || result.error || !result.transcript) {
        pushModelMessage(
          result.error ?? "음성을 글자로 바꾸지 못했습니다. 다시 시도해 주세요.",
        );
        return;
      }

      setDraft(result.transcript);
      await sendMessage(result.transcript);
    } catch {
      setIsSending(false);
      pushModelMessage("음성을 처리하지 못했습니다. 다시 시도해 주세요.");
    }
  }

  function stopFallbackRecording() {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
      return;
    }

    fallbackRecordingRef.current = false;
    clearRecordingTimer();
    setIsListening(false);
    stopMediaTracks();
  }

  // Web Speech API가 실패하면 마이크로 녹음한 뒤 Gemini가 받아 적습니다.
  async function startFallbackRecording(deviceId?: string, label?: string) {
    if (!navigator.mediaDevices?.getUserMedia) {
      pushModelMessage("이 브라우저에서는 마이크를 사용할 수 없습니다.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: deviceId
          ? {
              deviceId: { exact: deviceId },
              echoCancellation: true,
              noiseSuppression: true,
            }
          : true,
      });
      const micLabel = label || stream.getAudioTracks()[0]?.label || "마이크";
      setListeningHint(
        `${micLabel}로 듣고 있습니다. 말씀이 끝나면 중지를 눌러 주세요.`,
      );
      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "";
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      fallbackRecordingRef.current = true;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };
      recorder.onstop = () => {
        void finishFallbackRecording();
      };

      recorder.start();
      setIsListening(true);
      recordingTimerRef.current = window.setTimeout(() => {
        stopFallbackRecording();
      }, 8000);
    } catch {
      fallbackRecordingRef.current = false;
      setIsListening(false);
      stopMediaTracks();
      pushModelMessage("마이크 권한을 허용한 뒤 다시 시도해 주세요.");
    }
  }

  // 마이크 버튼으로 한국어 음성을 텍스트로 바꾼 뒤 Gemini에게 보냅니다.
  async function handleMicClick() {
    if (isSending) {
      return;
    }

    if (isListening) {
      micStartIdRef.current += 1;
      if (fallbackRecordingRef.current) {
        stopFallbackRecording();
        return;
      }

      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const startId = micStartIdRef.current + 1;
    micStartIdRef.current = startId;
    setIsListening(true);
    setListeningHint("사용할 마이크를 확인하고 있습니다.");

    let chosenMic = { deviceId: "", label: "", forceRecording: false };
    try {
      chosenMic = await chooseWorkingMicrophone();
    } catch {
      setIsListening(false);
      pushModelMessage("마이크 권한을 허용한 뒤 다시 시도해 주세요.");
      return;
    }

    if (micStartIdRef.current !== startId) {
      return;
    }

    // 이어폰 연결로 기본 마이크가 먹통일 때는 소리가 들어오는 마이크로 바로 녹음합니다.
    if (chosenMic.forceRecording) {
      fallbackRecordingRef.current = true;
      await startFallbackRecording(chosenMic.deviceId, chosenMic.label);
      return;
    }

    const recognition = createSpeechRecognition();
    if (!recognition) {
      void startFallbackRecording(chosenMic.deviceId, chosenMic.label);
      return;
    }

    recognition.lang = "ko-KR";
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim() ?? "";
      if (transcript) {
        setDraft(transcript);
        void sendMessage(transcript);
      }
    };
    recognition.onerror = (event) => {
      const errorCode = event.error ?? "";

      // 사용자가 중지했거나 말이 없으면 녹음으로 넘기지 않습니다.
      if (errorCode === "aborted") {
        setIsListening(false);
        return;
      }

      if (errorCode === "no-speech") {
        fallbackRecordingRef.current = true;
        void startFallbackRecording(chosenMic.deviceId, chosenMic.label);
        return;
      }

      // Chrome이 아닌 브라우저에서는 Web Speech API가 network 오류로 끝나는 경우가 많습니다.
      fallbackRecordingRef.current = true;
      void startFallbackRecording(chosenMic.deviceId, chosenMic.label);
    };
    recognition.onend = () => {
      if (!fallbackRecordingRef.current) {
        setIsListening(false);
      }
    };

    recognitionRef.current = recognition;
    setListeningHint("듣고 있습니다. 말씀이 끝나면 중지를 눌러 주세요.");

    try {
      recognition.start();
    } catch {
      fallbackRecordingRef.current = true;
      void startFallbackRecording(chosenMic.deviceId, chosenMic.label);
    }
  }

  // 영수증 사진을 서버로 보내 금액, 날짜, 가게 이름을 읽습니다.
  async function handleReceiptChange(file: File | undefined) {
    if (!file || isSending) {
      return;
    }

    setIsSending(true);
    setMessages((current) => [
      ...current,
      {
        id: createMessageId(),
        role: "user",
        text: "영수증 사진을 올렸어요.",
        time: formatTime(),
      },
    ]);

    try {
      const imageBase64 = await compressReceiptImage(file);
      const response = await fetch("/api/receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64,
          mimeType: "image/jpeg",
        }),
      });
      const result = (await response.json()) as {
        error?: string;
        reply?: string;
        expenses?: Expense[];
      };

      setIsSending(false);

      if (!response.ok || result.error) {
        pushModelMessage(
          result.error ?? "영수증을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.",
        );
        return;
      }

      if (result.expenses) {
        setSavedExpenses(result.expenses);
      }

      pushModelMessage(result.reply ?? "영수증을 저장했습니다.");
    } catch {
      setIsSending(false);
      pushModelMessage("영수증 사진을 처리하지 못했습니다.");
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  // 이번 달 예산을 저장합니다.
  async function handleBudgetSave() {
    const amount = Number(budgetInput.replace(/,/g, ""));
    if (!Number.isInteger(amount) || amount <= 0) {
      pushModelMessage("예산은 0보다 큰 숫자로 입력해 주세요.");
      return;
    }

    try {
      const response = await fetch("/api/budget", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month: currentMonth, amount }),
      });
      const result = (await response.json()) as {
        storedInDb?: boolean;
        error?: string;
      };

      if (!result.storedInDb) {
        window.localStorage.setItem(
          `account-book-budget-${currentMonth}`,
          String(amount),
        );
      }

      setBudgetAmount(amount);
    } catch {
      window.localStorage.setItem(
        `account-book-budget-${currentMonth}`,
        String(amount),
      );
      setBudgetAmount(amount);
    }
  }

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
      <div className="flex shrink-0 gap-2 px-4 pt-3 sm:px-5">
        <button
          type="button"
          onClick={() => setViewMode("chat")}
          className={`rounded-full px-4 py-1.5 text-sm ${
            viewMode === "chat" ? "bg-[#1d1d1f] text-white" : "bg-white text-[#6e6e73]"
          }`}
        >
          대화
        </button>
        <button
          type="button"
          onClick={() => setViewMode("stats")}
          className={`rounded-full px-4 py-1.5 text-sm ${
            viewMode === "stats" ? "bg-[#1d1d1f] text-white" : "bg-white text-[#6e6e73]"
          }`}
        >
          통계
        </button>
      </div>

      {viewMode === "stats" ? (
      <section className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-3 pt-3 sm:px-5">
        <div className="rounded-[22px] bg-white px-4 py-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-[#6e6e73]">이번 달 예산</p>
              <p className="mt-1 text-sm text-[#1d1d1f]">
                지출 {formatAmount(monthSpent)}원
                {budgetAmount
                  ? ` / 예산 ${formatAmount(budgetAmount)}원 (${Math.round(budgetRatio * 100)}%)`
                  : " / 예산을 아직 정하지 않았습니다."}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                value={budgetInput}
                onChange={(event) => setBudgetInput(event.target.value)}
                placeholder="예: 300000"
                className="h-10 w-32 rounded-full bg-[#f5f5f7] px-3 text-sm outline-none"
              />
              <button
                type="button"
                onClick={() => void handleBudgetSave()}
                className="h-10 rounded-full bg-[#1d1d1f] px-4 text-sm font-medium text-white"
              >
                저장
              </button>
            </div>
          </div>
          {budgetAmount ? (
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#ececef]">
              <div
                className={`h-full ${budgetRatio >= 1 ? "bg-[#ff3b30]" : budgetRatio >= 0.8 ? "bg-[#ff9f0a]" : "bg-[#0071e3]"}`}
                style={{ width: `${Math.min(budgetRatio * 100, 100)}%` }}
              />
            </div>
          ) : null}
          {budgetAmount && budgetRatio >= 1 ? (
            <p className="mt-2 text-sm text-[#ff3b30]">
              이번 달 예산을 초과했습니다. 지출을 한 번 더 살펴보세요.
            </p>
          ) : null}
          {budgetAmount && budgetRatio >= 0.8 && budgetRatio < 1 ? (
            <p className="mt-2 text-sm text-[#c93400]">
              이번 달 예산의 80% 이상을 사용했습니다.
            </p>
          ) : null}
        </div>

        <ExpenseCharts expenses={savedExpenses} />
      </section>
      ) : (
      <>
      <section className="shrink-0 space-y-3 px-4 pb-3 pt-3 sm:px-5">
        {budgetAmount && budgetRatio >= 0.8 ? (
          <p className={`rounded-[18px] px-4 py-2 text-sm ${budgetRatio >= 1 ? "bg-[#ffeceb] text-[#ff3b30]" : "bg-[#fff4e5] text-[#c93400]"}`}>
            {budgetRatio >= 1
              ? "이번 달 예산을 초과했습니다. 지출을 한 번 더 살펴보세요."
              : "이번 달 예산의 80% 이상을 사용했습니다."}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {(["전체", ...EXPENSE_CATEGORIES] as const).map((category) => (
            <button
              key={category}
              type="button"
              onClick={() => setCategoryFilter(category)}
              className={`rounded-full px-3 py-1.5 text-sm ${
                categoryFilter === category
                  ? "bg-[#1d1d1f] text-white"
                  : "bg-white text-[#6e6e73]"
              }`}
            >
              {category}
            </button>
          ))}
        </div>

        <div className="flex items-end justify-between gap-3">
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

        {filteredExpenses.length === 0 ? (
          <p className="rounded-[22px] bg-white px-4 py-5 text-center text-sm text-[#6e6e73]">
            아직 저장된 지출이 없습니다.
          </p>
        ) : (
          <ul className="flex max-h-32 flex-col gap-2 overflow-y-auto pr-1 sm:max-h-36">
            {filteredExpenses.map((expense) => (
              <li
                key={expense.id}
                className="flex items-center justify-between gap-3 rounded-[20px] bg-white px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-base font-medium text-[#1d1d1f]">
                    {expense.description}
                  </p>
                  <p className="mt-0.5 text-sm text-[#6e6e73]">
                    {expense.date} · {expense.category}
                  </p>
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
      </>
      )}

      {/* 하단: 마이크, 영수증, 메시지 입력 창과 전송 버튼입니다. */}
      <form
        className="shrink-0 border-t border-black/5 bg-white px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4"
        onSubmit={handleSubmit}
      >
        {isListening ? (
          <p className="mb-2 text-center text-sm text-[#6e6e73]">
            {listeningHint}
          </p>
        ) : null}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleMicClick()}
            disabled={isSending}
            aria-label={isListening ? "음성 인식 중지" : "음성으로 입력"}
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-medium ${
              isListening
                ? "bg-[#ff3b30] text-white"
                : "bg-[#f5f5f7] text-[#1d1d1f]"
            }`}
          >
            {isListening ? "중지" : "마이크"}
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isSending}
            aria-label="영수증 사진 올리기"
            className="flex h-12 shrink-0 items-center justify-center rounded-full bg-[#f5f5f7] px-3 text-sm font-medium text-[#1d1d1f]"
          >
            영수증
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(event) =>
              void handleReceiptChange(event.target.files?.[0])
            }
          />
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
