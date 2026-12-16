// Diálogo "CAI del proveedor": su tabla de CAI, cada uno con su rango y su
// fecha límite (decisiones 3 y 8 de la cliente). Un CAI no se borra ni se
// edita: se desactiva y se registra otro. Que los rangos activos no se crucen
// lo revisa la base; aquí solo se muestra su mensaje.
// También da el estado de un CAI (vigente, por vencer, vencido), que usa la
// lista de proveedores: así los avisos de 15 y 7 días están en un solo lugar.
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const P = window.Portal;

  // Avisos de vencimiento del CAI con 15 y 7 días (decisión 7 de la cliente).
  const DIAS_AVISO_CAI = 15;
  const DIAS_AVISO_URGENTE_CAI = 7;
  const MS_POR_DIA = 86400000;

  let empresa = null;
  let proveedor = null;
  let alCambiar = null;       // los entrega admin.js en preparar()
  let buscarProveedor = null;

  // ---------- Estado de un CAI ----------

  function textoVence(dias) {
    if (dias === 0) return 'Vence hoy';
    return 'Vence en ' + dias + (dias === 1 ? ' día' : ' días');
  }

  function estado(fechaLimite) {
    if (!fechaLimite) return { texto: 'Sin CAI', clase: 'pill-gris', grupo: 'vencido' };

    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const limite = new Date(fechaLimite + 'T00:00:00');
    const dias = Math.round((limite - hoy) / MS_POR_DIA);

    if (dias < 0) return { texto: 'Vencido', clase: 'pill-rojo', grupo: 'vencido' };
    if (dias <= DIAS_AVISO_URGENTE_CAI) return { texto: textoVence(dias), clase: 'pill-rojo', grupo: 'por-vencer' };
    if (dias <= DIAS_AVISO_CAI) return { texto: textoVence(dias), clase: 'pill-naranja', grupo: 'por-vencer' };
    return { texto: 'Vigente', clase: 'pill-verde', grupo: 'vigente' };
  }

  // Fecha límite del CAI que se muestra de un proveedor (el activo que vence
  // más tarde, lo elige el servidor), o null si no tiene.
  function fechaLimite(proveedor) {
    return proveedor.cai_actual ? proveedor.cai_actual.fecha_limite : null;
  }

  // Cuántos proveedores tienen el CAI vigente, por vencer y vencido (o sin CAI).
  function contarPorEstado(proveedores) {
    const conteo = { vigente: 0, 'por-vencer': 0, vencido: 0 };
    proveedores.forEach(function (p) { conteo[estado(fechaLimite(p)).grupo] += 1; });
    return conteo;
  }

  function pill(texto, clase) {
    const span = document.createElement('span');
    span.className = 'pill ' + clase;
    span.textContent = texto;
    return span;
  }

  // ---------- El diálogo ----------

  function preparar(opciones) {
    alCambiar = opciones.alCambiar;
    buscarProveedor = opciones.buscarProveedor;

    $('boton-cerrar-cai').addEventListener('click', function () { $('dialogo-cai').close(); });
    $('boton-agregar-cai').addEventListener('click', mostrarFormulario);
    $('boton-cancelar-cai').addEventListener('click', ocultarFormulario);
    $('formulario-cai').addEventListener('submit', function (evento) { void guardar(evento); });
  }

  function abrir(empresaActual, proveedorElegido) {
    empresa = empresaActual;
    proveedor = proveedorElegido;
    ocultarFormulario();
    P.mostrarEstado('error-estado-cai', '');
    pintar();
    $('dialogo-cai').showModal();
  }

  function pintar() {
    $('titulo-dialogo-cai').textContent = 'CAI de ' + proveedor.nombre_comercial;
    $('cai-sub').textContent = proveedor.codigo + ' · ' + proveedor.razon_social;

    const items = proveedor.cais.map(itemDeCai);
    $('lista-cai').replaceChildren.apply($('lista-cai'), items);
    P.mostrarEstado('estado-cai', items.length === 0 ? 'Este proveedor todavía no tiene CAI registrados.' : '');
  }

  // Después de registrar o cambiar un estado: la lista trae los CAI nuevos.
  async function despuesDeCambiar() {
    await alCambiar();
    proveedor = buscarProveedor(proveedor.id) || proveedor;
    pintar();
  }

  function itemDeCai(cai) {
    const li = document.createElement('li');
    li.className = 'movimiento' + (cai.activo ? '' : ' movimiento-anulado');

    const texto = document.createElement('div');
    const titulo = document.createElement('strong');
    titulo.textContent = cai.cai;
    const detalle = document.createElement('small');
    detalle.textContent = 'Del ' + cai.rango_desde + ' al ' + cai.rango_hasta +
      ' · Fecha límite ' + P.formatoFecha(cai.fecha_limite);
    texto.append(titulo, detalle);

    const situacion = cai.activo ? estado(cai.fecha_limite) : { texto: 'Desactivado', clase: 'pill-gris' };
    li.append(texto, pill(situacion.texto, situacion.clase), botonDeEstado(cai));
    return li;
  }

  function botonDeEstado(cai) {
    const accion = cai.activo ? 'Desactivar' : 'Activar';
    return P.botonChico(accion, accion + ' el CAI ' + cai.cai, function () { void cambiarEstado(cai); });
  }

  async function cambiarEstado(cai) {
    P.mostrarEstado('error-estado-cai', '');
    try {
      await P.api('/api/proveedores/' + encodeURIComponent(proveedor.id) + '/cai/' +
        encodeURIComponent(cai.id) + '/estado', {
        metodo: 'PATCH',
        cuerpo: { empresa_id: empresa.id, activo: !cai.activo }
      });
      await despuesDeCambiar();
    } catch (error) {
      P.mostrarEstado('error-estado-cai', error.message);
    }
  }

  // ---------- Registrar ----------

  function mostrarFormulario() {
    $('formulario-cai').reset();
    P.mostrarEstado('error-cai', '');
    $('formulario-cai').hidden = false;
    $('boton-agregar-cai').hidden = true;
  }

  function ocultarFormulario() {
    $('formulario-cai').hidden = true;
    $('boton-agregar-cai').hidden = false;
  }

  async function guardar(evento) {
    evento.preventDefault();
    const boton = $('boton-guardar-cai');

    // Desactivado mientras se envía: un doble clic no registra dos veces.
    boton.disabled = true;
    P.mostrarEstado('error-cai', '');

    try {
      await P.api('/api/proveedores/' + encodeURIComponent(proveedor.id) + '/cai', {
        metodo: 'POST',
        cuerpo: {
          empresa_id: empresa.id,
          cai: $('campo-cai').value.trim(),
          rango_desde: $('campo-rango-desde').value.trim(),
          rango_hasta: $('campo-rango-hasta').value.trim(),
          fecha_limite: $('campo-fecha-limite').value
        }
      });
      ocultarFormulario();
      await despuesDeCambiar();
    } catch (error) {
      P.mostrarEstado('error-cai', error.message);
    } finally {
      boton.disabled = false;
    }
  }


  window.CaiProveedor = { preparar, abrir, estado, fechaLimite, contarPorEstado, pill };
})();
