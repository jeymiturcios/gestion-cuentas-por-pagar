// Pantalla "Proveedores": la lista con el estado de su CAI, registrar y
// editar la ficha, su tabla de CAI y desactivar o volver a activar.
// Nada se borra (decisión de la autora, 15/12/2026).
(async function () {
  const $ = function (id) { return document.getElementById(id); };
  const P = window.Portal;
  const Cai = window.CaiProveedor;

  // Qué proveedores se ven según el filtro.
  const FILTROS = {
    activos: function (p) { return p.activo; },
    desactivados: function (p) { return !p.activo; },
    todos: function () { return true; }
  };

  let empresa = null;
  let proveedores = [];

  $('buscador').addEventListener('input', pintar);
  $('filtro-activo').addEventListener('change', pintar);
  $('boton-nuevo-proveedor').addEventListener('click', function () { window.FormularioProveedor.abrir(empresa); });

  window.FormularioProveedor.preparar({ alGuardar: recargar });
  Cai.preparar({ alCambiar: recargar, buscarProveedor: buscarProveedor });

  await P.iniciar({ alCambiarEmpresa: cargarProveedores });

  // ---------- Proveedores ----------

  async function cargarProveedores(empresaElegida) {
    empresa = empresaElegida || null;
    proveedores = [];
    $('cuerpo-tabla').replaceChildren();
    $('boton-nuevo-proveedor').disabled = !empresa;
    if (!empresa) {
      $('empresa-actual').textContent = '';
      mostrarEstado('Elija una empresa.');
      return;
    }
    $('empresa-actual').textContent = empresa.razon_social;
    mostrarEstado('Cargando proveedores…');

    try {
      proveedores = await P.api('/api/proveedores?' +
        new URLSearchParams({ empresa_id: empresa.id, incluir_inactivos: 'true' }));
      pintar();
    } catch (e) {
      mostrarEstado('No se pudieron cargar los proveedores. Intente de nuevo.');
    }
  }

  // Después de guardar o cambiar algo: la lista vuelve a pedirse al servidor.
  function recargar() {
    return cargarProveedores(empresa);
  }

  function buscarProveedor(id) {
    return proveedores.find(function (p) { return p.id === id; });
  }

  // El CAI que se muestra es el activo que vence más tarde (lo calcula la API).
  function fechaLimiteDelCai(p) {
    return p.cai_actual ? p.cai_actual.fecha_limite : null;
  }

  // ---------- Resumen y tabla ----------

  function pintar() {
    const activos = proveedores.filter(function (p) { return FILTROS.activos(p); });
    pintarResumen(activos);

    const seVe = FILTROS[$('filtro-activo').value];
    const termino = $('buscador').value.trim().toLowerCase();
    const visibles = proveedores
      .filter(function (p) { return seVe(p); })
      .filter(function (p) {
        return [p.codigo, p.razon_social, p.nombre_comercial, p.rtn]
          .some(function (valor) { return (valor || '').toLowerCase().includes(termino); });
      });

    $('cuerpo-tabla').replaceChildren.apply($('cuerpo-tabla'), visibles.map(filaDeProveedor));

    if (proveedores.length === 0) mostrarEstado('Esta empresa todavía no tiene proveedores registrados.');
    else if (visibles.length === 0) mostrarEstado('Ningún proveedor coincide con la búsqueda.');
    else mostrarEstado('');
  }

  // El resumen cuenta solo los activos: con los desactivados ya no se trabaja.
  function pintarResumen(activos) {
    const conteo = { vigente: 0, 'por-vencer': 0, vencido: 0 };
    activos.forEach(function (p) { conteo[Cai.estado(fechaLimiteDelCai(p)).grupo] += 1; });
    $('kpi-total').textContent = activos.length;
    $('kpi-vigente').textContent = conteo.vigente;
    $('kpi-por-vencer').textContent = conteo['por-vencer'];
    $('kpi-vencido').textContent = conteo.vencido;
    $('contador').textContent = activos.length;
  }

  function filaDeProveedor(p) {
    const tr = document.createElement('tr');
    if (!p.activo) tr.className = 'fila-anulada';

    tr.appendChild(P.celda('Proveedor', p.nombre_comercial, p.codigo + ' · ' + p.razon_social));
    tr.appendChild(P.celda('RTN / NIT', p.rtn, p.tipo === 'EXTRANJERO' ? 'Extranjero · ' + p.codigo_pais : ''));
    tr.appendChild(P.celda('Contacto', p.telefono, p.contacto_nombre || p.email));
    tr.appendChild(P.celda('CAI vence', P.formatoFecha(fechaLimiteDelCai(p))));
    tr.appendChild(celdaDeEstado(p));
    tr.appendChild(celdaDeAcciones(p));
    return tr;
  }

  function celdaDeEstado(p) {
    const td = document.createElement('td');
    td.dataset.etiqueta = 'Estado del CAI';
    const situacion = p.activo ? Cai.estado(fechaLimiteDelCai(p)) : { texto: 'Proveedor desactivado', clase: 'pill-gris' };
    td.appendChild(Cai.pill(situacion.texto, situacion.clase));
    return td;
  }

  function celdaDeAcciones(p) {
    const td = document.createElement('td');
    td.dataset.etiqueta = 'Acciones';
    td.className = 'celda-acciones';
    const nombre = ' el proveedor ' + p.nombre_comercial;

    td.appendChild(P.botonChico('Editar', 'Editar' + nombre, function () { window.FormularioProveedor.abrir(empresa, p); }));
    td.appendChild(P.botonChico('CAI', 'Ver los CAI de' + nombre, function () { Cai.abrir(empresa, p); }));
    const accion = p.activo ? 'Desactivar' : 'Activar';
    td.appendChild(P.botonChico(accion, accion + nombre, function () { void cambiarEstado(p); }));
    return td;
  }

  // ---------- Desactivar y volver a activar ----------

  // Desactivar no borra nada: sus facturas y pagos siguen igual, solo deja
  // de aparecer al registrar facturas y pagos nuevos.
  async function cambiarEstado(p) {
    if (p.activo && !window.confirm('¿Desactivar a ' + p.nombre_comercial + '? ' +
      'No se borra: sus facturas y pagos siguen igual, pero ya no se le podrán registrar facturas nuevas.')) {
      return;
    }

    try {
      await P.api('/api/proveedores/' + encodeURIComponent(p.id) + '/estado', {
        metodo: 'PATCH',
        cuerpo: { empresa_id: empresa.id, activo: !p.activo }
      });
      await recargar();
    } catch (error) {
      mostrarEstado(error.message);
    }
  }

  function mostrarEstado(texto) {
    P.mostrarEstado('estado-tabla', texto);
  }
})().catch(window.Portal.mostrarFalloInesperado);
