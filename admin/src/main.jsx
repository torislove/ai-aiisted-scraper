import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import UiThemeRuntime from '@shared/ui/UiThemeRuntime';
import './admin.css';

const basename = typeof window !== 'undefined' && window.location.pathname.startsWith('/admin') ? '/admin' : '/';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter basename={basename}>
      <UiThemeRuntime />
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
