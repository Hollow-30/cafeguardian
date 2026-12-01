import Link from "next/link"
import { BrandMark } from "@/components/brand-mark"

const notFoundCopy = {
  title: "No encontramos esta página",
  description: "Puede que el enlace esté mal escrito o que la página ya no exista.",
  back: "Volver al inicio",
} as const

export default function NotFound() {
  return (
    <main className="min-h-screen bg-white px-4 py-12 text-slate-900 sm:px-6">
      <div className="mx-auto flex max-w-xl flex-col items-center gap-6 text-center">
        <BrandMark />
        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-coffee-700">Error 404</p>
        <h1 className="text-3xl font-bold text-coffee-950">{notFoundCopy.title}</h1>
        <p className="text-base leading-7 text-slate-700">{notFoundCopy.description}</p>
        <Link href="/" className="cg-button">{notFoundCopy.back}</Link>
      </div>
    </main>
  )
}
