import { Disc3, UserRound, X } from "lucide-react";

/**
 * Cover (square, disc) or artist (circle, person) of a blocked song. The registered image takes the icon's place;
 * a dashed border means the default image of the list is being used.
 */
export default function BlockedArtSlot({ kind, own, fallback, isDefault = false, onPick, onClear }: {
  kind: "capa" | "artista"; own: string | null; fallback?: string | null; isDefault?: boolean; onPick: () => void; onClear: () => void;
}) {
  const image = own || fallback || null, Icon = kind === "capa" ? Disc3 : UserRound, name = kind === "capa" ? "Capa" : "Artista";
  const title = own ? `${name}: clique para trocar` : image ? `${name}: usando a imagem padrão. Clique para colocar uma só desta música` : `${name}: clique para cadastrar`;
  return (
    <div className="flex w-12 flex-col items-center gap-0.5">
      <div className="relative">
        <button type="button" onClick={onPick} title={title} aria-label={title}
          className={`${kind === "capa" ? "blocked-art-cover " : ""}flex h-9 w-9 items-center justify-center overflow-hidden bg-white`}
          style={{ border: own ? "2px solid #0055ff" : image ? "2px dashed #7aa6ff" : "1.5px solid #cbd5e1", color: "#64748b" }}>
          {image ? <img src={image} alt="" className="h-full w-full object-cover" /> : <Icon size={18} strokeWidth={1.8} />}
        </button>
        {own && <button type="button" onClick={onClear} title={isDefault ? `Remover ${name.toLowerCase()} padrão` : `Remover e voltar para a imagem padrão`} aria-label={`Remover ${name.toLowerCase()}`}
          className="absolute -right-2 -top-2 flex h-[18px] w-[18px] items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 hover:text-red-600"><X size={11} /></button>}
      </div>
      <span className="text-[9px] font-bold text-slate-500">{name}</span>
    </div>
  );
}
