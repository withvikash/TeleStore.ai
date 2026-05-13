import express from "express";
import path from "path";
import multer from "multer";
import axios from "axios";
import FormData from "form-data";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = 3000;
const upload = multer({ 
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB limit
});

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TELEGRAM_BOT_TOKEN) {
  console.warn("TELEGRAM_BOT_TOKEN is missing. Telegram features will not work.");
}
const TELEGRAM_API_BASE = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}`;

app.use(express.json());

// API Routes
app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

// Proxy upload to Telegram
app.post("/api/upload", upload.single("file"), async (req: any, res: any) => {
  try {
    const { chatId } = req.body;
    const file = req.file;

    if (!file || !chatId) {
      return res.status(400).json({ error: "Missing file or chatId" });
    }

    const formData = new FormData();
    formData.append("chat_id", chatId);
    formData.append("document", file.buffer, {
      filename: file.originalname,
      contentType: file.mimetype,
    });

    const response = await axios.post(`${TELEGRAM_API_BASE}/sendDocument`, formData, {
      headers: formData.getHeaders(),
    });

    if (response.data.ok) {
      const result = response.data.result;
      const fileId = result.document.file_id;
      res.json({
        success: true,
        fileId,
        fileName: result.document.file_name,
        mimeType: result.document.mime_type,
        size: result.document.file_size,
      });
    } else {
      res.status(500).json({ error: "Telegram upload failed", details: response.data });
    }
  } catch (error: any) {
    console.error("Upload error:", error.response?.data || error.message);
    res.status(500).json({ error: "Internal server error" });
  }
});

// Proxy download/stream from Telegram
app.get("/api/download/:fileId", async (req: any, res: any) => {
  try {
    const { fileId } = req.params;
    
    // Get file path from Telegram
    const filePathResponse = await axios.get(`${TELEGRAM_API_BASE}/getFile?file_id=${fileId}`);
    if (!filePathResponse.data.ok) {
      return res.status(404).json({ error: "File not found on Telegram" });
    }

    const filePath = filePathResponse.data.result.file_path;
    const fileUrl = `https://api.telegram.org/file/bot${TELEGRAM_BOT_TOKEN}/${filePath}`;

    // Stream the file back to the client
    const response = await axios.get(fileUrl, { responseType: "stream" });
    
    // Set headers
    const contentType = response.headers["content-type"];
    const contentLength = response.headers["content-length"];
    if (typeof contentType === 'string') res.setHeader("Content-Type", contentType);
    if (typeof contentLength === 'string' || typeof contentLength === 'number') res.setHeader("Content-Length", contentLength);
    
    response.data.pipe(res);
  } catch (error: any) {
    console.error("Download error:", error.response?.data || error.message);
    res.status(500).json({ error: "Failed to download file" });
  }
});

// Vite middleware setup
async function setupVite() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

setupVite();
