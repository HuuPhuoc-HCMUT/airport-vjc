import Logo from "../Logo";

// Shown on the projector at /?qr. public/playground-qr.svg is a QR code of <server>/?play (generate it once, see README).
export default function QrPage() {
  const url = `${location.origin}/?play`;
  return (
    <div className="qrpage">
      <Logo size={40} />
      <h1>TurnSync playground</h1>
      <img src="/playground-qr.svg" alt={`QR code for ${url}`} onError={(e) => { e.currentTarget.style.display = "none"; }} />
      <p className="url">{url}</p>
      <ol>
        <li>Scan the code with your phone camera</li>
        <li>Tap <b>Start tour</b></li>
        <li>Follow the card at the bottom of the screen</li>
      </ol>
    </div>
  );
}
