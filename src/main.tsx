import React from "react";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import ReactDOM from "react-dom/client";
import App from "./App";
import QrPage from "./views/QrPage";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {new URLSearchParams(location.search).has("qr") ? <FluentProvider theme={webLightTheme} className="app-provider"><QrPage /></FluentProvider> : <App />}
  </React.StrictMode>,
);
