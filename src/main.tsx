import './lib/escapeKey';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider } from './context/AuthContext';
import { UndoProvider } from './context/UndoContext';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <AuthProvider>
        <UndoProvider>
          <App />
        </UndoProvider>
      </AuthProvider>
    </ThemeProvider>
  </React.StrictMode>
);
