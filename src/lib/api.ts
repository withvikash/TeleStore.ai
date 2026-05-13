import axios from "axios";

export async function uploadToTelegram(file: File, chatId: string) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("chatId", chatId);

  const response = await axios.post("/api/upload", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });

  return response.data;
}

export function getFileUrl(fileId: string) {
  return `/api/download/${fileId}`;
}
