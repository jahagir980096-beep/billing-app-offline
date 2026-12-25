import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { LanguageProvider } from './i18n/LanguageContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';
import './styles/mobileApp.css';
import { applyUiFontStyle, applyUnifiedPrintStyle } from './services/unifiedPrintStyleService';

applyUnifiedPrintStyle();
applyUiFontStyle();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </ErrorBoundary>,
);
