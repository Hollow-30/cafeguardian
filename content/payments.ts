export const paymentContent = {
  title: "Pasar a Premium",
  privacy: "El comprobante solo se usa para validar el pago.",
  amountLabel: "Monto referencial",
  amount: "S/12",
  referenceLabel: "Código de referencia",
  yapeTitle: "Yape",
  transferTitle: "Transferencia bancaria",
  cardTitle: "Tarjeta (Culqi)",
  cardHint: "Checkout oficial Culqi.",
  cardHintLive: "Pago seguro con el SDK oficial de Culqi.",
  cardPay: "Pagar S/12",
  cardSuccess: "Pago aceptado. Premium activado.",
  culqiKeysMissing:
    "Faltan llaves Culqi en .env (NEXT_PUBLIC_CULQI_PUBLIC_KEY y CULQI_SECRET_KEY).",
  paymentDataPending: "Los datos de pago se publicarán pronto",
  next: "Continuar",
  receiptTitle: "Sube tu comprobante",
  receiptHelp: "Imagen o PDF de hasta 5 MB.",
  chooseFile: "Elegir comprobante",
  send: "Enviar solicitud",
  offline: "Se enviará cuando tengas conexión.",
  myPayments: "Mis pagos",
  empty: "Aún no tienes solicitudes de pago.",
  reason: "Motivo del rechazo",
} as const

export type PaymentDetails = {
  yapeNumero: string
  yapeQr: string
  banco: string
  cuenta: string
  titular: string
}

/** Datos de Yape y transferencia. Reemplaza los "[Por definir]" por los reales para habilitar el pago. */
export const paymentDetails: PaymentDetails = {
  yapeNumero: "[Por definir]",
  yapeQr: "[Por definir]",
  banco: "[Por definir]",
  cuenta: "[Por definir]",
  titular: "[Por definir]",
}

const PLACEHOLDER = "[Por definir]"

/** Único criterio de "placeholder": un dato vacío o que todavía dice "[Por definir]". */
export function hasPendingPaymentData(details: PaymentDetails): boolean {
  return Object.values(details).some((value) => !value.trim() || value.includes(PLACEHOLDER))
}

