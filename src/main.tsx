import React from 'react';
import { createRoot } from 'react-dom/client';
import { PrivacyProvider } from './core/privacy';
import App from './App';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PrivacyProvider>
      <App />
    </PrivacyProvider>
  </React.StrictMode>,
);
