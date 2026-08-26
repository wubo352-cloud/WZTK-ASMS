import { BrowserRouter, Route, Routes } from 'react-router-dom';

import { InitializationPage } from './InitializationPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="*" element={<InitializationPage />} />
      </Routes>
    </BrowserRouter>
  );
}
