// Eventos en vivo (Server-Sent Events). En memoria: suficiente para un solo servidor.
export function crearEventos() {
  const clientes = new Set();

  function abrir(req, reply, filtro) {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': conectado\n\n');
    const cliente = { res, filtro };
    clientes.add(cliente);
    const latido = setInterval(() => res.write(': ping\n\n'), 25000);
    req.raw.on('close', () => { clearInterval(latido); clientes.delete(cliente); });
  }

  function emitir(evento) {
    const datos = `event: ${evento.tipo}\ndata: ${JSON.stringify(evento)}\n\n`;
    for (const c of clientes) if (c.filtro(evento)) c.res.write(datos);
  }

  return { abrir, emitir, get conectados() { return clientes.size; } };
}
