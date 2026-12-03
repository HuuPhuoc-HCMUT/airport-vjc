import {
  Airplane20Regular,
  ArrowLeft20Regular,
  ArrowSync20Regular,
  Document20Regular,
  ShieldCheckmark20Regular,
  SignOut20Regular,
  WeatherMoon20Regular,
  WeatherSunny20Regular,
} from "@fluentui/react-icons";

// Decorative icons inherit their colour from the surrounding control.
export const SunIcon = () => <WeatherSunny20Regular aria-hidden="true" />;
export const MoonIcon = () => <WeatherMoon20Regular aria-hidden="true" />;
export const LogoutIcon = () => <SignOut20Regular aria-hidden="true" />;
export const BackIcon = () => <ArrowLeft20Regular aria-hidden="true" />;
export const ShieldIcon = () => <ShieldCheckmark20Regular aria-hidden="true" />;
export const PlaneIcon = () => <Airplane20Regular aria-hidden="true" />;
export const RefreshIcon = () => <ArrowSync20Regular aria-hidden="true" />;
export const DocIcon = () => <Document20Regular aria-hidden="true" />;
