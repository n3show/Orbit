import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// First, because it declares the order of the CSS layers.
import './styles.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
