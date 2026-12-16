// Piezas de pantalla que comparten los tres reportes: un bloque con título
// y total, una tabla y la distribución de la mora. Los números ya vienen
// calculados del servidor; aquí solo se muestran.
(function () {
  const P = window.Portal;
  const NOMBRE_MONEDA = { HNL: 'lempiras', USD: 'dólares' };

  function crear(etiqueta, clase, texto) {
    const elemento = document.createElement(etiqueta);
    if (clase) elemento.className = clase;
    if (texto !== undefined) elemento.textContent = texto;
    return elemento;
  }

  // Sección con encabezado (título a la izquierda, total a la derecha).
  function bloque(titulo, total) {
    const seccion = crear('section', 'tabla-tarjeta bloque-tabla');
    const encabezado = crear('div', 'bloque-tabla-encabezado');
    encabezado.append(crear('h2', '', titulo), crear('span', 'bloque-tabla-total', total || ''));
    seccion.appendChild(encabezado);
    return seccion;
  }

  // columnas: [{ titulo, valor(fila), detalle(fila)? }]
  function tabla(columnas, filas) {
    const elemento = crear('table', 'tabla');
    const encabezados = crear('tr');
    columnas.forEach(function (c) {
      const th = crear('th', '', c.titulo);
      th.scope = 'col';
      encabezados.appendChild(th);
    });
    elemento.appendChild(crear('thead')).appendChild(encabezados);

    const cuerpo = elemento.appendChild(crear('tbody'));
    filas.forEach(function (fila) {
      const tr = cuerpo.appendChild(crear('tr'));
      columnas.forEach(function (c) {
        tr.appendChild(P.celda(c.titulo, c.valor(fila), c.detalle ? c.detalle(fila) : ''));
      });
    });
    return elemento;
  }

  // mora: [{ tramo, monto }] de una sola moneda, en el orden de los tramos.
  function mora(lista, moneda) {
    const contenedor = crear('div', 'mora-moneda');
    const dl = crear('dl', 'calculo mora');
    lista.forEach(function (t) {
      const par = crear('div');
      par.append(crear('dt', '', t.tramo), crear('dd', '', P.formatoMonto(t.monto, moneda)));
      dl.appendChild(par);
    });
    contenedor.append(crear('h3', '', 'Distribución de la mora en ' + NOMBRE_MONEDA[moneda]), dl);
    return contenedor;
  }

  function aviso(texto) {
    return crear('p', 'estado-tabla', texto);
  }

  function nombreMoneda(moneda) {
    return NOMBRE_MONEDA[moneda];
  }

  // dias_vencidos = fecha de corte − vencimiento: solo se menciona si ya venció.
  function textoDeAtraso(diasVencidos) {
    if (!(diasVencidos > 0)) return '';
    return diasVencidos + (diasVencidos === 1 ? ' día vencida' : ' días vencida');
  }

  window.PiezasReporte = { bloque, tabla, mora, aviso, nombreMoneda, textoDeAtraso };
})();
