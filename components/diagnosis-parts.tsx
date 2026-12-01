"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { ArrowLeft, ArrowRight, ImageOff, Leaf, ZoomIn, ZoomOut } from "lucide-react"
import { historyCopy } from "@/content/history"

/** Miniatura del historial: si la imagen no carga, muestra una hoja con «Imagen no disponible». */
export function Thumbnail({ src, alt }: { src: string; alt: string }) {
  const [broken, setBroken] = useState(false)

  useEffect(() => {
    setBroken(false)
  }, [src])

  return (
    <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-coffee-50">
      {src && !broken ? (
        <img src={src} alt={alt} className="size-full object-cover" onError={() => setBroken(true)} />
      ) : broken ? (
        <Leaf className="size-8 text-coffee-700" role="img" aria-label={historyCopy.imageUnavailable} />
      ) : (
        <Leaf className="size-8 text-coffee-700" aria-hidden="true" />
      )}
    </div>
  )
}

/** Foto del detalle con acercar/alejar; si no carga, avisa «Imagen no disponible». */
export function DiagnosisImage({ src, alt }: { src: string; alt: string }) {
  const [broken, setBroken] = useState(false)
  const [zoom, setZoom] = useState(1)

  useEffect(() => {
    setBroken(false)
  }, [src])

  return (
    <>
      <div className="overflow-hidden rounded-2xl border border-coffee-100 bg-coffee-50 p-2">
        {src && !broken ? (
          <img
            src={src}
            alt={alt}
            className="max-h-[28rem] w-full object-contain transition-transform"
            style={{ transform: `scale(${zoom})` }}
            onError={() => setBroken(true)}
          />
        ) : (
          <div className="flex flex-col items-center gap-2 p-8 text-center text-sm text-slate-600">
            <ImageOff className="size-10 text-coffee-700" aria-hidden="true" />
            <p>{historyCopy.imageUnavailable}</p>
          </div>
        )}
      </div>
      <div className="flex gap-3">
        <button type="button" aria-label="Alejar imagen" className="min-h-12 rounded-xl border border-coffee-200 px-4 hover:bg-coffee-50" onClick={() => setZoom((value) => Math.max(1, value - 0.25))}>
          <ZoomOut aria-hidden="true" />
        </button>
        <button type="button" aria-label="Acercar imagen" className="min-h-12 rounded-xl border border-coffee-200 px-4 hover:bg-coffee-50" onClick={() => setZoom((value) => Math.min(2, value + 0.25))}>
          <ZoomIn aria-hidden="true" />
        </button>
      </div>
    </>
  )
}

/** Anterior / Siguiente entre diagnósticos; sin destino se muestra deshabilitado. */
export function DiagnosisPager({ previousId, nextId }: { previousId?: string; nextId?: string }) {
  return (
    <nav aria-label="Navegar entre diagnósticos" className="flex justify-between gap-3 border-t border-coffee-100 pt-4">
      {previousId ? (
        <Link className="inline-flex min-h-12 items-center gap-2 text-coffee-800 underline" href={`/historial/${previousId}`}>
          <ArrowLeft aria-hidden="true" />
          Anterior
        </Link>
      ) : (
        <span aria-disabled="true" className="inline-flex min-h-12 items-center gap-2 text-slate-400">
          <ArrowLeft aria-hidden="true" />
          Anterior
        </span>
      )}
      {nextId ? (
        <Link className="inline-flex min-h-12 items-center gap-2 text-coffee-800 underline" href={`/historial/${nextId}`}>
          Siguiente
          <ArrowRight aria-hidden="true" />
        </Link>
      ) : (
        <span aria-disabled="true" className="inline-flex min-h-12 items-center gap-2 text-slate-400">
          Siguiente
          <ArrowRight aria-hidden="true" />
        </span>
      )}
    </nav>
  )
}
