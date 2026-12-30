import React, {
  createContext,
  useContext,
  useState,
  useRef,
  type FC,
  type ReactNode,
} from 'react';

import { useAuth } from './AuthContext';

const CHATBOT_PATH = '/ai-chat';

interface ChatbotContextType {
  isOpen: boolean;
  inputText: string;
  setInputText: React.Dispatch<React.SetStateAction<string>>;
  openChat: () => void;
  closeChat: () => void;
  toggleChat: () => void;
  askWithPrompt: (prompt: string) => void;
}

const ChatbotContext = createContext<ChatbotContextType | undefined>(undefined);

export const ChatbotProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const { currentPath, navigate } = useAuth();
  const pathWithoutQuery = currentPath.split('?')[0];
  const normalizedPath =
    pathWithoutQuery === '/'
      ? pathWithoutQuery
      : `/${pathWithoutQuery.split('/').filter(Boolean).join('/')}`;
  const isOpen = normalizedPath === CHATBOT_PATH;
  const previousPath = useRef('/');
  const [inputText, setInputText] = useState('');

  const openChat = () => {
    if (isOpen) return;
    previousPath.current = location.pathname + location.search + location.hash;
    navigate(CHATBOT_PATH);
  };

  const closeChat = () => navigate(previousPath.current);
  const toggleChat = isOpen ? closeChat : openChat;

  const askWithPrompt = (prompt: string) => {
    setInputText(prompt);
    openChat();
  };

  return (
    <ChatbotContext.Provider
      value={{
        isOpen,
        inputText,
        setInputText,
        openChat,
        closeChat,
        toggleChat,
        askWithPrompt,
      }}
    >
      {children}
    </ChatbotContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useChatbot = (): ChatbotContextType => {
  const context = useContext(ChatbotContext);
  if (!context) {
    throw new Error('useChatbot must be used within a ChatbotProvider');
  }
  return context;
};
