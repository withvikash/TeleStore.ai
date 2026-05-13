import React, { useState, useEffect } from 'react';
import { 
  Folder as FolderIcon, 
  File as FileIcon, 
  Upload, 
  Plus, 
  Search, 
  LayoutGrid, 
  List, 
  ChevronRight, 
  Share2, 
  Info,
  LogOut,
  BrainCircuit,
  Image as ImageIcon,
  Video as VideoIcon,
  FileText,
  Download,
  Trash2,
  MoreVertical,
  Maximize2
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  addDoc, 
  serverTimestamp, 
  doc, 
  updateDoc, 
  deleteDoc,
  getDocs,
  setDoc,
  getDoc
} from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from './lib/firebase';
import { signInAnonymously } from 'firebase/auth';
import { uploadToTelegram, getFileUrl } from './lib/api';
import { analyzeFile } from './lib/ai';
import { File as FileType, Folder as FolderType } from './types';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import Markdown from 'react-markdown';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

function Property({ label, value, isPrivacy }: { label: string; value: string; isPrivacy?: boolean }) {
  return (
    <div className="space-y-1">
      <p className="text-[10px] font-bold text-text-muted uppercase tracking-wider">{label}</p>
      <div className="flex items-center gap-2">
        {isPrivacy && <div className={cn("w-1.5 h-1.5 rounded-full", value.includes('Public') ? "bg-green-500" : "bg-slate-300")} />}
        <p className="text-xs font-semibold text-text-main">{value}</p>
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState<{ chatId: string; uid: string } | null>(null);
  const [chatIdInput, setChatIdInput] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [folders, setFolders] = useState<FolderType[]>([]);
  const [files, setFiles] = useState<FileType[]>([]);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [path, setPath] = useState<{ id: string | null; name: string }[]>([{ id: null, name: 'Root' }]);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [isUploading, setIsUploading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedFile, setSelectedFile] = useState<FileType | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [filterType, setFilterType] = useState<'all' | 'image' | 'video' | 'doc'>('all');

  useEffect(() => {
    // Basic session persistence
    const savedUser = localStorage.getItem('teledrive_user');
    if (savedUser) {
      const u = JSON.parse(savedUser);
      signInAnonymously(auth).then((cred) => {
        setUser({ ...u, uid: cred.user.uid });
      });
    }
  }, []);

  useEffect(() => {
    if (!user) return;

    const pathForFolders = 'folders';
    const qFolders = query(collection(db, pathForFolders), where('userId', '==', user.uid));
    const unsubscribeFolders = onSnapshot(qFolders, (snapshot) => {
      setFolders(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as FolderType)));
    }, (error) => handleFirestoreError(error, OperationType.LIST, pathForFolders));

    const pathForFiles = 'files';
    const qFiles = query(collection(db, pathForFiles), where('userId', '==', user.uid));
    const unsubscribeFiles = onSnapshot(qFiles, (snapshot) => {
      setFiles(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as FileType)));
    }, (error) => handleFirestoreError(error, OperationType.LIST, pathForFiles));

    return () => {
      unsubscribeFolders();
      unsubscribeFiles();
    };
  }, [user]);

  const [isRegistering, setIsRegistering] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isAuthRestricted, setIsAuthRestricted] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatIdInput) return;
    setIsLoggingIn(true);
    setLoginError(null);
    setIsAuthRestricted(false);
    try {
      const cred = await signInAnonymously(auth).catch(err => {
        if (err.code === 'auth/admin-restricted-operation') {
          setIsAuthRestricted(true);
          throw new Error('Anonymous Auth is disabled in your Firebase project.');
        }
        throw err;
      });
      const userRef = doc(db, 'users', cred.user.uid);
      const userSnap = await getDoc(userRef).catch(err => {
        handleFirestoreError(err, OperationType.GET, `users/${cred.user.uid}`);
        throw err;
      });
      
      if (!userSnap.exists()) {
        await setDoc(userRef, {
          chatId: chatIdInput,
          createdAt: serverTimestamp(),
          lastActive: serverTimestamp()
        }).catch(err => {
          handleFirestoreError(err, OperationType.CREATE, `users/${cred.user.uid}`);
          throw err;
        });
      }

      const userData = { chatId: chatIdInput, uid: cred.user.uid };
      localStorage.setItem('teledrive_user', JSON.stringify(userData));
      setUser(userData);
    } catch (err: any) {
      console.error(err);
      setLoginError(err.message || 'Login failed. Please try again.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleCreateFolder = async () => {
    const name = prompt('Enter folder name:');
    if (!name || !user) return;
    try {
      await addDoc(collection(db, 'folders'), {
        name,
        parentId: currentFolderId,
        userId: user.uid,
        createdAt: serverTimestamp()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'folders');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    setIsUploading(true);
    try {
      // 1. Upload to Telegram via Express
      const teleResult = await uploadToTelegram(file, user.chatId);
      
      // 2. Save metadata to Firestore
      await addDoc(collection(db, 'files'), {
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        telegramFileId: teleResult.fileId,
        folderId: currentFolderId,
        userId: user.uid,
        isPublic: false,
        createdAt: serverTimestamp()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'files');
    } finally {
      setIsUploading(false);
    }
  };

  const navigateTo = (folder: { id: string | null; name: string }) => {
    setCurrentFolderId(folder.id);
    if (folder.id === null) {
      setPath([{ id: null, name: 'Root' }]);
    } else {
      // Find the path to this folder (simplified for demo)
      setPath([...path, folder]);
    }
  };

  const filteredItems = {
    folders: folders.filter(f => f.parentId === currentFolderId && f.name.toLowerCase().includes(searchTerm.toLowerCase())),
    files: files.filter(f => {
      const matchesSearch = f.name.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesFolder = f.folderId === currentFolderId;
      const matchesType = filterType === 'all' 
        || (filterType === 'image' && f.mimeType.startsWith('image/'))
        || (filterType === 'video' && f.mimeType.startsWith('video/'))
        || (filterType === 'doc' && (f.mimeType.includes('pdf') || f.mimeType.includes('text') || f.mimeType.includes('word')));
      return matchesSearch && matchesFolder && matchesType;
    })
  };

  const handleAnalyze = async (file: FileType) => {
    if (isAnalyzing) return;
    setIsAnalyzing(true);
    try {
      // For images, we can try to get a small base64, but for now just analyze name/type
      const summary = await analyzeFile(file.name, file.mimeType);
      await updateDoc(doc(db, 'files', file.id), { aiSummary: summary }).catch(err => {
        handleFirestoreError(err, OperationType.UPDATE, `files/${file.id}`);
        throw err;
      });
      setSelectedFile({ ...file, aiSummary: summary });
    } catch (err) {
      console.error(err);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-bg flex items-center justify-center p-4 selection:bg-accent/20 overflow-y-auto">
        <div className="max-w-md w-full bg-white border border-border shadow-xl shadow-slate-200/50 rounded-[32px] p-10 space-y-8 my-8">
          <div className="text-center space-y-3">
            <div className="inline-flex items-center justify-center w-20 h-20 rounded-[24px] bg-accent/10 text-accent mb-2 transition-transform hover:rotate-3">
              <BrainCircuit size={40} />
            </div>
            <h1 className="text-4xl font-bold text-text-main tracking-tight">TeleStore AI</h1>
            <p className="text-text-muted text-lg">{isRegistering ? "Get Started with Cloud Storage" : "Welcome Back"}</p>
          </div>

          <AnimatePresence mode="wait">
            {!isRegistering ? (
              <motion.form 
                key="login"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                onSubmit={handleLogin} 
                className="space-y-6"
              >
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-text-muted uppercase tracking-[0.2em] ml-1">Telegram Chat ID</label>
                  <input 
                    type="text" 
                    value={chatIdInput}
                    onChange={(e) => setChatIdInput(e.target.value)}
                    placeholder="Enter your Chat ID"
                    className={cn(
                      "w-full bg-slate-50 border text-text-main rounded-2xl px-5 py-4 focus:outline-none focus:ring-4 focus:ring-accent/10 transition-all font-mono text-center text-xl tracking-widest",
                      loginError ? "border-red-400 focus:border-red-500" : "border-border focus:border-accent"
                    )}
                  />
                  {loginError && !isAuthRestricted && (
                    <motion.p 
                      initial={{ opacity: 0, y: -5 }} 
                      animate={{ opacity: 1, y: 0 }}
                      className="text-xs text-red-500 font-medium text-center mt-3 bg-red-50 p-3 rounded-xl border border-red-100"
                    >
                      {loginError}
                    </motion.p>
                  )}

                  {isAuthRestricted && (
                    <motion.div 
                      initial={{ opacity: 0, y: -5 }} 
                      animate={{ opacity: 1, y: 0 }}
                      className="p-5 bg-orange-50 border border-orange-200 rounded-2xl space-y-3 mt-4"
                    >
                      <div className="flex items-center gap-2 text-orange-800">
                        <Info size={14} className="flex-shrink-0" />
                        <p className="text-xs font-bold uppercase tracking-wider">Auth Setup Required</p>
                      </div>
                      <p className="text-xs text-orange-900 leading-relaxed">
                        Anonymous Auth is disabled. To fix this:
                      </p>
                      <ol className="text-[11px] text-orange-900/80 space-y-2 list-decimal ml-4">
                        <li>Open the <a href="https://console.firebase.google.com/project/gen-lang-client-0940695393/authentication/providers" target="_blank" rel="noopener noreferrer" className="underline font-bold text-orange-900 hover:text-orange-950">Firebase Console</a></li>
                        <li>Click <b>Add new provider</b></li>
                        <li>Select <b>Anonymous</b> and <b>Enable</b> it</li>
                      </ol>
                      <p className="text-[10px] text-orange-700/70 pt-1 italic">Then try logging in again.</p>
                    </motion.div>
                  )}
                </div>
                <button 
                  type="submit"
                  disabled={isLoggingIn}
                  className="w-full bg-accent hover:bg-blue-600 text-white font-bold py-4 rounded-2xl transition-all shadow-lg shadow-blue-500/20 disabled:opacity-50 active:scale-[0.98] flex items-center justify-center gap-2"
                >
                  {isLoggingIn ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                      Connecting...
                    </>
                  ) : 'Access My Files'}
                </button>
                <div className="text-center">
                  <button type="button" onClick={() => setIsRegistering(true)} className="text-sm font-medium text-accent hover:underline">
                    New here? Register my ID
                  </button>
                </div>
              </motion.form>
            ) : (
              <motion.div 
                key="register"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-6"
              >
                <div className="bg-slate-50 rounded-2xl p-6 space-y-4">
                  <div className="space-y-4">
                    <div className="flex gap-4">
                      <div className="w-8 h-8 rounded-full bg-accent/20 text-accent flex items-center justify-center text-xs font-bold flex-shrink-0">1</div>
                      <div className="space-y-1">
                        <p className="font-bold text-text-main text-sm">Find @userinfobot</p>
                        <p className="text-xs text-text-muted leading-relaxed">Search for it on Telegram and start a conversation.</p>
                      </div>
                    </div>
                    <div className="flex gap-4">
                      <div className="w-8 h-8 rounded-full bg-accent/20 text-accent flex items-center justify-center text-xs font-bold flex-shrink-0">2</div>
                      <div className="space-y-1">
                        <p className="font-bold text-text-main text-sm">Get your ID</p>
                        <p className="text-xs text-text-muted leading-relaxed">It will reply with your unique ID (e.g., <span className="font-mono bg-white px-1">123456789</span>).</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <button 
                    onClick={() => setIsRegistering(false)}
                    className="w-full bg-accent text-white font-bold py-4 rounded-2xl transition-all shadow-lg active:scale-[0.98]"
                  >
                    I have my ID now
                  </button>
                  <button 
                    onClick={() => setIsRegistering(false)}
                    className="w-full text-xs font-bold text-slate-400 hover:text-text-main transition-colors uppercase tracking-widest"
                  >
                    Go back to login
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <div className="pt-6 border-t border-border flex flex-col items-center gap-2">
            <p className="text-[10px] font-bold text-text-muted uppercase tracking-[0.2em]">{isRegistering ? "Registration Guide" : "Cloud Security Status"}</p>
            <div className="flex gap-2">
              <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
              <div className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse delay-75" />
              <div className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-pulse delay-150" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-bg text-text-main font-sans selection:bg-accent/20 overflow-hidden">
      {/* Sidebar */}
      <aside className="w-64 flex flex-col bg-sidebar text-white/70 overflow-hidden flex-shrink-0">
        <div className="p-8">
          <div className="flex items-center gap-3 text-accent mb-10">
            <div className="w-8 h-8 bg-accent rounded-lg flex items-center justify-center text-white">
              <BrainCircuit size={20} />
            </div>
            <span className="font-bold text-xl tracking-tight text-white">TeleStore AI</span>
          </div>

          <nav className="space-y-1.5">
            <button onClick={() => setFilterType('all')} className={cn("w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all", filterType === 'all' ? "bg-accent/15 text-white" : "hover:bg-white/5 hover:text-white")}>
              <LayoutGrid size={18} /> My Files
            </button>
            <button onClick={() => setFilterType('image')} className={cn("w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all", filterType === 'image' ? "bg-accent/15 text-white" : "hover:bg-white/5 hover:text-white")}>
              <ImageIcon size={18} /> Photos
            </button>
            <button onClick={() => setFilterType('video')} className={cn("w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all", filterType === 'video' ? "bg-accent/15 text-white" : "hover:bg-white/5 hover:text-white")}>
              <VideoIcon size={18} /> Videos
            </button>
            <button onClick={() => setFilterType('doc')} className={cn("w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all", filterType === 'doc' ? "bg-accent/15 text-white" : "hover:bg-white/5 hover:text-white")}>
              <FileText size={18} /> Documents
            </button>
          </nav>

          <div className="mt-8">
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest px-4 mb-3">AI Features</p>
            <div className="space-y-1">
              <div className="px-4 py-2 text-xs text-slate-400 flex items-center gap-2">
                <div className="w-1 h-1 rounded-full bg-accent" /> Smart Organize
              </div>
              <div className="px-4 py-2 text-xs text-slate-400 flex items-center gap-2">
                <div className="w-1 h-1 rounded-full bg-accent" /> Transcription
              </div>
            </div>
          </div>
        </div>

        <div className="mt-auto p-8 border-t border-white/5">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-white text-xs font-bold ring-2 ring-white/5">
              {user.chatId.slice(0, 2)}
            </div>
            <div className="overflow-hidden">
              <p className="text-sm font-semibold text-white truncate font-mono">{user.chatId}</p>
              <p className="text-[10px] text-slate-500 uppercase tracking-wider">Connected Bot</p>
            </div>
          </div>
          <button 
            onClick={() => { localStorage.removeItem('teledrive_user'); setUser(null); }}
            className="flex items-center gap-2 text-sm text-slate-400 hover:text-red-400 transition-colors w-full px-4"
          >
            <LogOut size={14} /> Logout
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col overflow-hidden bg-bg">
        {/* Header */}
        <header className="h-16 border-b border-border flex items-center justify-between px-8 bg-white/80 backdrop-blur-md sticky top-0 z-10">
          <div className="flex items-center gap-2 text-sm font-medium text-text-muted overflow-hidden max-w-xl">
            {path.map((p, i) => (
              <React.Fragment key={p.id || 'root'}>
                {i > 0 && <ChevronRight size={14} className="text-slate-300" />}
                <button 
                  onClick={() => navigateTo(p)}
                  className="hover:text-accent transition-colors whitespace-nowrap p-1 rounded hover:bg-slate-50"
                >
                  {p.name}
                </button>
              </React.Fragment>
            ))}
          </div>

          <div className="flex items-center gap-6">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" size={16} />
              <input 
                type="text" 
                placeholder="Search files..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="bg-slate-100 border border-transparent rounded-xl pl-10 pr-4 py-2 text-sm focus:outline-none focus:bg-white focus:border-accent/30 transition-all w-72"
              />
            </div>
            <div className="flex bg-slate-100 rounded-xl p-1 border border-slate-200">
              <button 
                onClick={() => setViewMode('grid')}
                className={cn("p-1.5 rounded-lg transition-all", viewMode === 'grid' ? "bg-white text-accent shadow-sm" : "text-text-muted hover:text-text-main")}
              >
                <LayoutGrid size={16} />
              </button>
              <button 
                onClick={() => setViewMode('list')}
                className={cn("p-1.5 rounded-lg transition-all", viewMode === 'list' ? "bg-white text-accent shadow-sm" : "text-text-muted hover:text-text-main")}
              >
                <List size={16} />
              </button>
            </div>
          </div>
        </header>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-10 custom-scrollbar">
          <div className="flex items-center justify-between mb-10">
            <div>
              <h2 className="text-3xl font-bold text-text-main tracking-tight">
                {currentFolderId ? folders.find(f => f.id === currentFolderId)?.name : 'My Storage'}
              </h2>
              <p className="text-sm text-text-muted mt-1">Manage and access your cloud assets powered by AI</p>
            </div>
            <div className="flex gap-3">
              <button 
                onClick={handleCreateFolder}
                className="flex items-center gap-2 bg-white hover:bg-slate-50 border border-border text-text-main px-5 py-2.5 rounded-xl text-sm font-semibold transition-all shadow-sm active:scale-[0.98]"
              >
                <Plus size={18} /> New Folder
              </button>
              <label className="flex items-center gap-2 bg-accent hover:bg-blue-600 text-white px-5 py-2.5 rounded-xl text-sm font-bold transition-all shadow-lg shadow-blue-500/20 cursor-pointer active:scale-[0.98]">
                <Upload size={18} />
                {isUploading ? 'Uploading...' : 'Upload File'}
                <input type="file" className="hidden" onChange={handleFileUpload} disabled={isUploading} />
              </label>
            </div>
          </div>

          <div className={cn(
            "gap-6",
            viewMode === 'grid' ? "grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6" : "space-y-3"
          )}>
            <AnimatePresence mode="popLayout">
              {/* Folders */}
              {filteredItems.folders.map(folder => (
                <motion.div
                  layout
                  key={folder.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  onClick={() => navigateTo(folder)}
                  className={cn(
                    "group relative bg-white border border-border hover:border-accent hover:shadow-xl hover:shadow-slate-200/50 cursor-pointer transition-all duration-300",
                    viewMode === 'grid' ? "aspect-square rounded-3xl flex flex-col p-6" : "flex items-center gap-5 p-4 rounded-2xl"
                  )}
                >
                  <div className={cn(
                    "bg-blue-50 text-accent rounded-xl flex items-center justify-center transition-transform group-hover:scale-110",
                    viewMode === 'grid' ? "w-14 h-14 mb-4" : "w-10 h-10"
                  )}>
                    <FolderIcon size={viewMode === 'grid' ? 32 : 20} fill="currentColor" fillOpacity={0.2} />
                  </div>
                  <div className={viewMode === 'list' ? 'flex-1' : ''}>
                    <p className="text-sm font-bold text-text-main truncate max-w-full">{folder.name}</p>
                    <p className="text-xs text-text-muted mt-0.5">
                      {files.filter(f => f.folderId === folder.id).length} items
                    </p>
                  </div>
                  <MoreVertical size={16} className="absolute top-6 right-6 opacity-0 group-hover:opacity-100 transition-opacity text-slate-400 hover:text-text-main" />
                </motion.div>
              ))}

              {/* Files */}
              {filteredItems.files.map(file => (
                <motion.div
                  layout
                  key={file.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  onClick={() => setSelectedFile(file)}
                  className={cn(
                    "group relative bg-white border border-border hover:border-accent hover:shadow-xl hover:shadow-slate-200/50 cursor-pointer transition-all duration-300",
                    viewMode === 'grid' ? "rounded-3xl p-6 flex flex-col" : "flex items-center gap-5 p-4 rounded-2xl"
                  )}
                >
                  <div className={viewMode === 'grid' ? "flex flex-col flex-1" : "flex items-center gap-5 flex-1"}>
                    <div className={cn(
                      "rounded-xl flex items-center justify-center transition-transform group-hover:scale-105",
                      viewMode === 'grid' ? "w-16 h-16 mb-6 mx-auto bg-slate-50" : "w-12 h-12 bg-slate-50"
                    )}>
                      {file.mimeType.startsWith('image/') ? <ImageIcon size={28} className="text-green-500" /> :
                       file.mimeType.startsWith('video/') ? <VideoIcon size={28} className="text-purple-500" /> :
                       <FileIcon size={28} className="text-blue-500" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-text-main truncate">{file.name}</p>
                      <div className="flex items-center gap-2 mt-1">
                        <span className={cn(
                          "text-[10px] font-bold px-1.5 py-0.5 rounded",
                          file.mimeType.includes('image') ? "bg-green-50 text-green-700" :
                          file.mimeType.includes('video') ? "bg-purple-50 text-purple-700" :
                          "bg-blue-50 text-blue-700"
                        )}>
                          {file.mimeType.split('/')[1]?.toUpperCase()}
                        </span>
                        <p className="text-[10px] text-text-muted font-medium">{formatSize(file.size)}</p>
                      </div>
                    </div>
                  </div>
                  
                  {viewMode === 'grid' && (
                    <div className="flex items-center justify-between mt-auto pt-4">
                      {file.aiSummary ? (
                        <div className="flex items-center gap-1.5 text-[10px] font-bold text-accent bg-accent/5 px-2 py-1 rounded-lg">
                          <BrainCircuit size={12} /> AI Summary
                        </div>
                      ) : (
                        <div />
                      )}
                      <button className="p-1.5 opacity-0 group-hover:opacity-100 hover:bg-slate-100 rounded-full transition-all text-slate-400 hover:text-text-main">
                        <MoreVertical size={16} />
                      </button>
                    </div>
                  )}
                </motion.div>
              ))}
            </AnimatePresence>

            {filteredItems.folders.length === 0 && filteredItems.files.length === 0 && (
              <div className="col-span-full py-32 flex flex-col items-center justify-center text-center">
                <div className="w-20 h-20 rounded-3xl bg-slate-100 flex items-center justify-center text-text-muted mb-6 transform -rotate-12 group hover:rotate-0 transition-transform">
                  <FileIcon size={40} className="opacity-20" />
                </div>
                <h3 className="text-xl font-bold text-text-main mb-2">No items here yet</h3>
                <p className="text-sm text-text-muted max-w-xs">Start organizing your space by uploading files or creating new folders.</p>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Detail Rail / AI Panel */}
      <AnimatePresence>
        {selectedFile && (
          <motion.div
            initial={{ x: 450, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 450, opacity: 0 }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="w-[450px] border-l border-border bg-white flex flex-col overflow-hidden shadow-2xl relative z-20"
          >
            <div className="h-16 border-b border-border flex items-center justify-between px-8 bg-white sticky top-0 z-10">
              <h3 className="font-bold text-text-main flex items-center gap-2">
                <Info size={18} className="text-accent" /> File Details
              </h3>
              <button 
                onClick={() => setSelectedFile(null)}
                className="p-2 hover:bg-slate-100 rounded-full transition-colors text-text-muted hover:text-text-main"
              >
                <Plus size={24} className="rotate-45" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-10 space-y-10 custom-scrollbar">
              <div className="space-y-6">
                <div className="aspect-video bg-slate-50 rounded-[32px] flex items-center justify-center border border-border/50 overflow-hidden group shadow-inner">
                  {selectedFile.mimeType.startsWith('image/') ? (
                    <img src={getFileUrl(selectedFile.telegramFileId)} alt={selectedFile.name} className="w-full h-full object-contain p-2" referrerPolicy="no-referrer" />
                  ) : selectedFile.mimeType.startsWith('video/') ? (
                    <video src={getFileUrl(selectedFile.telegramFileId)} controls className="w-full h-full" />
                  ) : (
                    <div className="flex flex-col items-center gap-4">
                      <FileIcon size={80} className="text-slate-200" />
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">{selectedFile.mimeType.split('/')[1]}</span>
                    </div>
                  )}
                </div>
                <div>
                  <h4 className="text-2xl font-bold text-text-main leading-tight tracking-tight break-words">{selectedFile.name}</h4>
                  <div className="flex items-center gap-2 mt-2">
                    <span className="text-[10px] font-bold text-accent bg-accent/5 px-2 py-1 rounded-full uppercase">Telegram ID</span>
                    <p className="text-[10px] text-text-muted font-mono">{selectedFile.telegramFileId}</p>
                  </div>
                </div>
              </div>

              <div className="flex gap-3">
                <a 
                  href={getFileUrl(selectedFile.telegramFileId)} 
                  download={selectedFile.name}
                  className="flex-1 flex items-center justify-center gap-2 bg-text-main text-white font-bold py-3.5 rounded-2xl text-sm hover:bg-sidebar transition-all shadow-lg shadow-slate-900/10 active:scale-[0.98]"
                >
                  <Download size={18} /> Download
                </a>
                <button className="flex-1 flex items-center justify-center gap-2 bg-white hover:bg-slate-50 border border-border text-text-main py-3.5 rounded-2xl text-sm font-bold transition-all shadow-sm active:scale-[0.98]">
                  <Share2 size={18} /> Share
                </button>
              </div>

              {/* AI Features Card */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h5 className="text-[11px] font-bold text-text-muted uppercase tracking-[0.2em]">AI Intelligence</h5>
                  {isAnalyzing && <div className="flex gap-1"><div className="w-1 h-1 bg-accent rounded-full animate-bounce" /><div className="w-1 h-1 bg-accent rounded-full animate-bounce delay-75" /><div className="w-1 h-1 bg-accent rounded-full animate-bounce delay-150" /></div>}
                </div>
                
                <button 
                  onClick={() => handleAnalyze(selectedFile)}
                  disabled={isAnalyzing}
                  className="w-full relative overflow-hidden group bg-gradient-to-br from-blue-600 to-indigo-600 p-[1px] rounded-3xl transition-all hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50"
                >
                  <div className="bg-white rounded-[23px] px-6 py-4 flex items-center justify-between group-hover:bg-transparent transition-colors">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center group-hover:bg-white group-hover:text-blue-600 transition-all">
                        <BrainCircuit size={20} />
                      </div>
                      <div className="text-left">
                        <p className="text-sm font-bold text-text-main group-hover:text-white transition-colors">Smart Analysis</p>
                        <p className="text-[10px] text-text-muted group-hover:text-white/70 transition-colors">Generate content insights with AI</p>
                      </div>
                    </div>
                    <ChevronRight size={16} className="text-slate-300 group-hover:text-white transition-colors" />
                  </div>
                </button>
                
                {selectedFile.aiSummary && (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-blue-50/50 border border-blue-100 rounded-3xl p-6"
                   >
                    <div className="flex items-center gap-2 text-xs font-bold text-blue-700 uppercase tracking-widest mb-4">
                      <BrainCircuit size={14} /> Smart Summary
                    </div>
                    <div className="prose prose-slate prose-sm text-blue-900/80 prose-headings:text-blue-950 prose-headings:font-bold prose-p:leading-relaxed prose-strong:text-blue-900">
                      <Markdown>{selectedFile.aiSummary}</Markdown>
                    </div>
                  </motion.div>
                )}
              </div>

              <div className="space-y-6 pt-10 border-t border-border">
                <h5 className="text-[11px] font-bold text-text-muted uppercase tracking-[0.2em]">File Properties</h5>
                <div className="grid grid-cols-2 gap-y-6 gap-x-10">
                  <Property label="File Size" value={formatSize(selectedFile.size)} />
                  <Property label="Category" value={selectedFile.mimeType.split('/')[1]?.toUpperCase() || 'UNKNOWN'} />
                  <Property label="Added On" value={selectedFile.createdAt?.toDate().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) || 'Just now'} />
                  <Property label="Privacy" value={selectedFile.isPublic ? 'Public Share' : 'Private Only'} isPrivacy />
                </div>
              </div>

              <div className="pt-6">
                <button 
                  onClick={async () => {
                    if (confirm('Are you sure you want to delete this file? This action cannot be undone.')) {
                      await deleteDoc(doc(db, 'files', selectedFile.id));
                      setSelectedFile(null);
                    }
                  }}
                  className="w-full flex items-center justify-center gap-2 text-red-500/60 hover:text-red-500 hover:bg-red-50 py-3 rounded-2xl text-xs font-bold transition-all border border-transparent hover:border-red-100"
                >
                  <Trash2 size={16} /> Delete Permanently
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
}
