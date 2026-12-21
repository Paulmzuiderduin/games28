import React from 'react';
import { createRoot } from 'react-dom/client';
import 'flag-icons/css/flag-icons.min.css';
import App from './App.jsx';
import { initializeAnalytics } from './lib/analytics.js';
import './fonts.css';
import './styles.css';

initializeAnalytics();

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
