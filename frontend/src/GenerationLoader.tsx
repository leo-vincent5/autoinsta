import { useEffect, useState } from "react";
import "./generation-loader.css";

type Props = {
  count?: number;
  title?: string;
};

export default function GenerationLoader({ count = 1, title = "Création de la description" }: Props) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(value => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const activeStep = count === 1 ? 0 : Math.min(count - 1, Math.floor(seconds / 34));

  return (
    <div className="generation-loader" role="status" aria-live="polite">
      <div className="loader-orbit"><i /><i /><i /><span>AI</span></div>
      <div className="loader-copy">
        <p className="eyebrow">MISTRAL ANALYSE LES PHOTOS</p>
        <h3>{title}</h3>
        <span>Analyse visuelle et adaptation à ton style…</span>
        {count > 1 && <div className="loader-steps">
          {Array.from({ length: count }, (_, index) =>
            <div className={index < activeStep ? "done" : index === activeStep ? "active" : ""} key={index}>
              <i>{index < activeStep ? "✓" : index + 1}</i>
              <small>{index < activeStep ? "Prête" : index === activeStep ? "En cours" : "En attente"}</small>
            </div>
          )}
        </div>}
        <time>{seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`}</time>
        {count > 1 && <small className="loader-note">La clé gratuite espace les appels pour éviter une erreur de limite.</small>}
      </div>
    </div>
  );
}
