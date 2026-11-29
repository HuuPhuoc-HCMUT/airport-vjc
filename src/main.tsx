import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import QrPage from "./views/QrPage";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {new URLSearchParams(location.search).has("qr") ? <QrPage /> : <App />}
  </React.StrictMode>,
);
