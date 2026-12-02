// Fail closed: only an explicit, operator-approved enable value allows delivery.
export function sendingPaused(env = process.env) {
  return String(env.LANDVIEW_WHATSAPP_SEND_ENABLED || '').trim().toLowerCase() !== 'true'
}
export const maintenanceMessage = 'WhatsApp sending is paused for system maintenance. No message was sent.'
export function guardOutgoingSocket(socket, isPaused = sendingPaused) {
  const send = socket.sendMessage.bind(socket)
  socket.sendMessage = async (...args) => {
    if (isPaused()) throw Object.assign(new Error(maintenanceMessage), { status: 423 })
    return send(...args)
  }
  return socket
}
