(async function () {
  const $ = function (id) { return document.getElementById(id); };
  // Avisos de vencimiento del CAI con 15 y 7 días (decisión 7 de la cliente).
  const DIAS_AVISO_CAI = 15;
  const DIAS_AVISO_URGENTE_CAI = 7;
  const MS_POR_DIA = 86400000;

  let proveedores = [];

  $('buscador').addEventListener('input', pintar);

  await window.Portal.iniciar({ alCambiarEmpresa: cargarProveedores });

  // ---------- Proveedores ----------

  async function cargarProveedores(empresa) {
    proveedores = [];
    $('cuerpo-tabla').replaceChildren();
    if (!empresa) {
      $('empresa-actual').textContent = '';
      mostrarEstado('Elija una empresa.');
      return;
    }
    $('empresa-actual').textContent = empresa.razon_social;
    mostrarEstado('Cargando proveedores…');

    try {
      proveedores = await window.Portal.api('/api/proveedores?' + new URLSearchParams({ empresa_id: empresa.id }));
      pintar();
    } catch (e) {
      mostrarEstado('No se pudieron cargar los proveedores. Intente de nuevo.');
    }
  }

  // El CAI que se muestra es el activo que vence más tarde (lo calcula la API).
  function fechaLimiteDelCai(p) {
    return p.cai_actual ? p.cai_actual.fecha_limite : null;
  }

  function estadoCai(fechaLimite) {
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

  function textoVence(dias) {
    if (dias === 0) return 'Vence hoy';
    return 'Vence en ' + dias + (dias === 1 ? ' día' : ' días');
  }

  function pintar() {
    const celda = window.Portal.celda;
    const termino = $('buscador').value.trim().toLowerCase();
    const visibles = proveedores.filter(function (p) {
      return [p.razon_social, p.nombre_comercial, p.rtn]
        .some(function (valor) { return (valor || '').toLowerCase().includes(termino); });
    });

    const conteo = { vigente: 0, 'por-vencer': 0, vencido: 0 };
    proveedores.forEach(function (p) { conteo[estadoCai(fechaLimiteDelCai(p)).grupo] += 1; });
    $('kpi-total').textContent = proveedores.length;
    $('kpi-vigente').textContent = conteo.vigente;
    $('kpi-por-vencer').textContent = conteo['por-vencer'];
    $('kpi-vencido').textContent = conteo.vencido;
    $('contador').textContent = proveedores.length;

    const filas = visibles.map(function (p) {
      const estado = estadoCai(fechaLimiteDelCai(p));
      const tr = document.createElement('tr');

      tr.appendChild(celda('Proveedor', p.nombre_comercial, p.razon_social));
      tr.appendChild(celda('RTN', p.rtn));
      tr.appendChild(celda('Contacto', p.telefono, p.email));
      tr.appendChild(celda('CAI vence', window.Portal.formatoFecha(fechaLimiteDelCai(p))));

      const tdEstado = document.createElement('td');
      tdEstado.dataset.etiqueta = 'Estado del CAI';
      const pill = document.createElement('span');
      pill.className = 'pill ' + estado.clase;
      pill.textContent = estado.texto;
      tdEstado.appendChild(pill);
      tr.appendChild(tdEstado);

      return tr;
    });

    $('cuerpo-tabla').replaceChildren.apply($('cuerpo-tabla'), filas);

    if (proveedores.length === 0) mostrarEstado('Esta empresa todavía no tiene proveedores registrados.');
    else if (visibles.length === 0) mostrarEstado('Ningún proveedor coincide con la búsqueda.');
    else mostrarEstado('');
  }

  function mostrarEstado(texto) {
    window.Portal.mostrarEstado('estado-tabla', texto);
  }
})().catch(window.Portal.mostrarFalloInesperado);