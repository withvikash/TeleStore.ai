import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY as string });

export async function analyzeFile(fileName: string, mimeType: string, base64Data?: string) {
  try {
    const prompt = `You are a helpful file assistant. Analyze this file named "${fileName}" with mime type "${mimeType}". 
    If content is provided, summarize it. If no content is provided, explain what this type of file is usually used for.
    Provide a concise summary in markdown format.`;

    const parts: any[] = [{ text: prompt }];
    
    if (base64Data) {
      parts.push({
        inlineData: {
          mimeType,
          data: base64Data
        }
      });
    }

    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [{ parts }],
    });

    return response.text;
  } catch (error) {
    console.error("AI Analysis error:", error);
    return "AI analysis failed. Please try again later.";
  }
}
