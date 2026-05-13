export interface User {
  chatId: string;
  createdAt: any;
  lastActive: any;
}

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  userId: string;
  createdAt: any;
}

export interface File {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  telegramFileId: string;
  folderId: string | null;
  userId: string;
  isPublic?: boolean;
  aiSummary?: string;
  createdAt: any;
}
