// Respuestas REALES del backend (fase A de actividades y entregas, §10), copiadas del seed local con la actividad «Ensayo de prueba HTTP» (02/12/2026).
// SINCRONIZAR cuando cambie la forma de apps/backend/src/actividades/vistas.ts: volver a pedirlas con curl y pegarlas aquí.
// Tipadas como unknown a propósito: los adaptadores y el tipado no deben "adivinar" la forma.

// GET tutor/actividades
export const indiceTutor: unknown = {
  "cursos": [
    {
      "id": "69749354-b854-4440-80f1-433c31b5573e",
      "nombre": "Curso preparatorio de Gestión Pública 2026-II (en curso)",
      "estado": "en_curso",
      "estadoEtiqueta": "En curso",
      "soloLectura": false,
      "asignaturas": [
        {
          "id": "cmx5mtwwi000jgpijfg1vmf7n",
          "nombre": "Redacción Académica",
          "totalActividades": 1,
          "totalPublicadas": 1
        }
      ]
    }
  ]
}

// GET tutor/asignaturas/:id/actividades
export const asignaturaTutor: unknown = {
  "asignatura": {
    "id": "cmx5mtwwi000jgpijfg1vmf7n",
    "nombre": "Redacción Académica"
  },
  "curso": {
    "id": "69749354-b854-4440-80f1-433c31b5573e",
    "nombre": "Curso preparatorio de Gestión Pública 2026-II (en curso)",
    "estado": "en_curso",
    "estadoEtiqueta": "En curso"
  },
  "soloLectura": false,
  "actividades": [
    {
      "id": "cmx6gnja000035fij3kxvcmr4",
      "titulo": "Ensayo de prueba HTTP",
      "estado": "publicada",
      "disponibilidad": "abierta",
      "fechaPublicacion": {
        "iso": "2026-12-02T18:24:00.000Z",
        "texto": "02/12/2026 13:24",
        "local": "2026-12-02T13:24"
      },
      "fechaVencimiento": {
        "iso": "2026-12-05T18:29:00.000Z",
        "texto": "05/12/2026 13:29",
        "local": "2026-12-05T13:29"
      },
      "intentosMaximos": 2,
      "modalidad": "individual",
      "conjunto": null,
      "version": 2,
      "totalAdjuntos": 0,
      "entregaron": 1,
      "esperados": 1
    }
  ],
  "conjuntosDisponibles": [
    {
      "id": "cmx68i0ze000if6ij5kxavgkt",
      "nombre": "Grupos de lectura"
    },
    {
      "id": "cmx68i101000nf6ijmf0pskzv",
      "nombre": "Grupos del ensayo final"
    }
  ]
}

// GET tutor/actividades/:id
export const actividadTutor: unknown = {
  "actividad": {
    "id": "cmx6gnja000035fij3kxvcmr4",
    "titulo": "Ensayo de prueba HTTP",
    "estado": "publicada",
    "disponibilidad": "abierta",
    "fechaPublicacion": {
      "iso": "2026-12-02T18:24:00.000Z",
      "texto": "02/12/2026 13:24",
      "local": "2026-12-02T13:24"
    },
    "fechaVencimiento": {
      "iso": "2026-12-05T18:29:00.000Z",
      "texto": "05/12/2026 13:29",
      "local": "2026-12-05T13:29"
    },
    "intentosMaximos": 2,
    "modalidad": "individual",
    "conjunto": null,
    "version": 2,
    "totalAdjuntos": 0,
    "entregaron": 1,
    "esperados": 1,
    "asignatura": {
      "id": "cmx5mtwwi000jgpijfg1vmf7n",
      "nombre": "Redacción Académica"
    },
    "curso": {
      "id": "69749354-b854-4440-80f1-433c31b5573e",
      "nombre": "Curso preparatorio de Gestión Pública 2026-II (en curso)",
      "estado": "en_curso",
      "estadoEtiqueta": "En curso"
    },
    "soloLectura": false,
    "descripcion": "Prueba de humo. Datos ficticios.",
    "instrucciones": null,
    "creadoPor": "Andrés Villacís",
    "creadoEn": "2026-12-02T18:29:56.184Z",
    "actualizadaEn": {
      "iso": "2026-12-02T18:29:56.290Z",
      "texto": "02/12/2026 13:29",
      "local": "2026-12-02T13:29"
    },
    "adjuntos": [],
    "permisos": {
      "gestion": true,
      "libre": false,
      "motivoObligatorio": true,
      "fechas": false,
      "modalidadYConjunto": false,
      "bajarIntentos": false,
      "publicar": false,
      "retirarPublicacion": false,
      "borrar": false
    },
    "avisos": [],
    "totalIntentos": 1,
    "historial": [
      {
        "version": 2,
        "cambiadoEn": {
          "iso": "2026-12-02T18:29:56.296Z",
          "texto": "02/12/2026 13:29",
          "local": "2026-12-02T13:29"
        },
        "cambiadoPor": "Andrés Villacís",
        "motivo": null,
        "campos": [
          "estado"
        ]
      },
      {
        "version": 1,
        "cambiadoEn": {
          "iso": "2026-12-02T18:29:56.187Z",
          "texto": "02/12/2026 13:29",
          "local": "2026-12-02T13:29"
        },
        "cambiadoPor": "Andrés Villacís",
        "motivo": null,
        "campos": [
          "estado",
          "titulo",
          "adjuntos",
          "modalidad",
          "conjuntoId",
          "descripcion",
          "instrucciones",
          "intentosMaximos",
          "fechaPublicacion",
          "fechaVencimiento"
        ]
      }
    ],
    "registroDisponibilidad": [
      {
        "tipo": "abierta",
        "ciclo": 1,
        "efectivoEn": {
          "iso": "2026-12-02T18:24:00.000Z",
          "texto": "02/12/2026 13:24",
          "local": "2026-12-02T13:24"
        },
        "registradoEn": "2026-12-02T18:29:56.295Z",
        "origen": "sistema",
        "actor": null,
        "motivo": null
      },
      {
        "tipo": "publicada",
        "ciclo": 1,
        "efectivoEn": {
          "iso": "2026-12-02T18:29:56.288Z",
          "texto": "02/12/2026 13:29",
          "local": "2026-12-02T13:29"
        },
        "registradoEn": "2026-12-02T18:29:56.294Z",
        "origen": "usuario",
        "actor": "Andrés Villacís",
        "motivo": null
      }
    ]
  }
}

// GET tutor/actividades/:id/entregas
export const entregasTutor: unknown = {
  "actividad": {
    "id": "cmx6gnja000035fij3kxvcmr4",
    "titulo": "Ensayo de prueba HTTP",
    "asignaturaId": "cmx5mtwwi000jgpijfg1vmf7n",
    "modalidad": "individual",
    "disponibilidad": "abierta",
    "fechaVencimiento": {
      "iso": "2026-12-05T18:29:00.000Z",
      "texto": "05/12/2026 13:29",
      "local": "2026-12-05T13:29"
    },
    "intentosMaximos": 2,
    "conjunto": null
  },
  "curso": {
    "id": "69749354-b854-4440-80f1-433c31b5573e",
    "nombre": "Curso preparatorio de Gestión Pública 2026-II (en curso)",
    "estado": "en_curso",
    "estadoEtiqueta": "En curso"
  },
  "totales": {
    "esperados": 1,
    "entregaron": 1,
    "faltan": 0
  },
  "sujetos": [
    {
      "tipo": "estudiante",
      "matriculaId": "cmx5lk8wj000mcrijyd2ai32y",
      "grupoId": null,
      "nombre": "Gutiérrez Ramos Valeria",
      "correo": "valeria.gutierrez@correo.example",
      "integrantes": [],
      "entregaId": "7eeb6dd7-bf5a-4e0d-8174-4f8f32bfbf03",
      "retirado": false,
      "grupoArchivado": false,
      "estado": "entregada",
      "intentosUsados": 1,
      "intentosPermitidos": 2,
      "ultimoEnvio": {
        "intentoId": "cmx6gnjeu000a5fijwm590mvy",
        "numero": 1,
        "enviadoEn": {
          "iso": "2026-12-02T18:29:56.338Z",
          "texto": "02/12/2026 13:29",
          "local": "2026-12-02T13:29"
        },
        "enviadoPor": {
          "nombres": "Valeria",
          "apellidos": "Gutiérrez Ramos",
          "correo": "valeria.gutierrez@correo.example"
        }
      }
    }
  ],
  "sinGrupo": [],
  "gruposPorDebajoDelMinimo": []
}

// GET tutor/entregas/:id
export const entregaTutor: unknown = {
  "entrega": {
    "id": "7eeb6dd7-bf5a-4e0d-8174-4f8f32bfbf03",
    "actividad": {
      "id": "cmx6gnja000035fij3kxvcmr4",
      "titulo": "Ensayo de prueba HTTP",
      "asignaturaId": "cmx5mtwwi000jgpijfg1vmf7n",
      "modalidad": "individual"
    },
    "sujeto": {
      "tipo": "estudiante",
      "matriculaId": "cmx5lk8wj000mcrijyd2ai32y",
      "grupoId": null,
      "nombre": "Gutiérrez Ramos Valeria",
      "correo": "valeria.gutierrez@correo.example",
      "integrantes": [],
      "entregaId": "7eeb6dd7-bf5a-4e0d-8174-4f8f32bfbf03",
      "retirado": false,
      "grupoArchivado": false,
      "estado": "entregada",
      "intentosUsados": 1,
      "intentosPermitidos": 2,
      "ultimoEnvio": {
        "intentoId": "cmx6gnjeu000a5fijwm590mvy",
        "numero": 1,
        "enviadoEn": {
          "iso": "2026-12-02T18:29:56.338Z",
          "texto": "02/12/2026 13:29",
          "local": "2026-12-02T13:29"
        },
        "enviadoPor": {
          "nombres": "Valeria",
          "apellidos": "Gutiérrez Ramos",
          "correo": "valeria.gutierrez@correo.example"
        }
      }
    },
    "intentos": [
      {
        "id": "cmx6gnjeu000a5fijwm590mvy",
        "numero": 1,
        "enviadoEn": {
          "iso": "2026-12-02T18:29:56.338Z",
          "texto": "02/12/2026 13:29",
          "local": "2026-12-02T13:29"
        },
        "enviadoPor": {
          "nombres": "Valeria",
          "apellidos": "Gutiérrez Ramos",
          "correo": "valeria.gutierrez@correo.example"
        },
        "comentario": "Mi entrega",
        "plazoAplicado": {
          "iso": "2026-12-05T18:29:00.000Z",
          "texto": "05/12/2026 13:29",
          "local": "2026-12-05T13:29"
        },
        "archivos": [
          {
            "archivoId": "cmx6gnjex000b5fijcprgaku9",
            "nombre": "prueba.pdf",
            "formato": "pdf",
            "tipoMime": "application/pdf",
            "tamano": 45
          }
        ],
        "integrantes": []
      }
    ]
  }
}

// GET mi-curso/actividades
export const misActividades: unknown = {
  "cursos": [
    {
      "id": "69749354-b854-4440-80f1-433c31b5573e",
      "nombre": "Curso preparatorio de Gestión Pública 2026-II (en curso)",
      "estado": "en_curso",
      "estadoEtiqueta": "En curso",
      "matriculaId": "cmx5lk8wj000mcrijyd2ai32y",
      "soloLectura": false,
      "asignaturas": [
        {
          "id": "cmx5mtwwi000jgpijfg1vmf7n",
          "nombre": "Redacción Académica",
          "actividades": [
            {
              "id": "cmx6gnja000035fij3kxvcmr4",
              "titulo": "Ensayo de prueba HTTP",
              "asignaturaId": "cmx5mtwwi000jgpijfg1vmf7n",
              "modalidad": "individual",
              "disponibilidad": "abierta",
              "estado": "entregada",
              "fechaPublicacion": {
                "iso": "2026-12-02T18:24:00.000Z",
                "texto": "02/12/2026 13:24",
                "local": "2026-12-02T13:24"
              },
              "fechaVencimiento": {
                "iso": "2026-12-05T18:29:00.000Z",
                "texto": "05/12/2026 13:29",
                "local": "2026-12-05T13:29"
              },
              "intentosMaximos": 2,
              "intentosUsados": 1,
              "intentosRestantes": 1,
              "ultimoEnvio": {
                "iso": "2026-12-02T18:29:56.338Z",
                "texto": "02/12/2026 13:29",
                "local": "2026-12-02T13:29"
              },
              "puedeEntregar": true,
              "motivoSinEntrega": null,
              "sinGrupo": false,
              "actualizadaEn": null
            }
          ]
        }
      ]
    }
  ]
}

// GET mi-curso/actividades/:id
export const miActividad: unknown = {
  "actividad": {
    "id": "cmx6gnja000035fij3kxvcmr4",
    "titulo": "Ensayo de prueba HTTP",
    "asignaturaId": "cmx5mtwwi000jgpijfg1vmf7n",
    "modalidad": "individual",
    "disponibilidad": "abierta",
    "estado": "entregada",
    "fechaPublicacion": {
      "iso": "2026-12-02T18:24:00.000Z",
      "texto": "02/12/2026 13:24",
      "local": "2026-12-02T13:24"
    },
    "fechaVencimiento": {
      "iso": "2026-12-05T18:29:00.000Z",
      "texto": "05/12/2026 13:29",
      "local": "2026-12-05T13:29"
    },
    "intentosMaximos": 2,
    "intentosUsados": 1,
    "intentosRestantes": 1,
    "ultimoEnvio": {
      "iso": "2026-12-02T18:29:56.338Z",
      "texto": "02/12/2026 13:29",
      "local": "2026-12-02T13:29"
    },
    "puedeEntregar": true,
    "motivoSinEntrega": null,
    "sinGrupo": false,
    "actualizadaEn": null,
    "asignatura": {
      "id": "cmx5mtwwi000jgpijfg1vmf7n",
      "nombre": "Redacción Académica"
    },
    "curso": {
      "id": "69749354-b854-4440-80f1-433c31b5573e",
      "nombre": "Curso preparatorio de Gestión Pública 2026-II (en curso)",
      "estado": "en_curso",
      "estadoEtiqueta": "En curso",
      "matriculaId": "cmx5lk8wj000mcrijyd2ai32y",
      "soloLectura": false
    },
    "descripcion": "Prueba de humo. Datos ficticios.",
    "instrucciones": null,
    "adjuntos": [],
    "conjunto": null,
    "miGrupo": null,
    "avisos": [],
    "intentos": [
      {
        "id": "cmx6gnjeu000a5fijwm590mvy",
        "numero": 1,
        "enviadoEn": {
          "iso": "2026-12-02T18:29:56.338Z",
          "texto": "02/12/2026 13:29",
          "local": "2026-12-02T13:29"
        },
        "enviadoPor": {
          "nombres": "Valeria",
          "apellidos": "Gutiérrez Ramos",
          "correo": "valeria.gutierrez@correo.example"
        },
        "comentario": "Mi entrega",
        "plazoAplicado": {
          "iso": "2026-12-05T18:29:00.000Z",
          "texto": "05/12/2026 13:29",
          "local": "2026-12-05T13:29"
        },
        "archivos": [
          {
            "archivoId": "cmx6gnjex000b5fijcprgaku9",
            "nombre": "prueba.pdf",
            "formato": "pdf",
            "tipoMime": "application/pdf",
            "tamano": 45
          }
        ],
        "integrantes": []
      }
    ]
  }
}

// GET cursos/:id/actividades
export const cursoActividades: unknown = {
  "curso": {
    "id": "69749354-b854-4440-80f1-433c31b5573e",
    "nombre": "Curso preparatorio de Gestión Pública 2026-II (en curso)",
    "estado": "en_curso",
    "estadoEtiqueta": "En curso"
  },
  "asignaturas": [
    {
      "id": "cmx5mtwwr000lgpijhcmtsi19",
      "nombre": "Estadística Básica",
      "actividades": []
    },
    {
      "id": "cmx5mtwwi000jgpijfg1vmf7n",
      "nombre": "Redacción Académica",
      "actividades": [
        {
          "id": "cmx6gnja000035fij3kxvcmr4",
          "titulo": "Ensayo de prueba HTTP",
          "estado": "publicada",
          "disponibilidad": "abierta",
          "fechaPublicacion": {
            "iso": "2026-12-02T18:24:00.000Z",
            "texto": "02/12/2026 13:24",
            "local": "2026-12-02T13:24"
          },
          "fechaVencimiento": {
            "iso": "2026-12-05T18:29:00.000Z",
            "texto": "05/12/2026 13:29",
            "local": "2026-12-05T13:29"
          },
          "intentosMaximos": 2,
          "modalidad": "individual",
          "conjunto": null,
          "version": 2,
          "totalAdjuntos": 0,
          "entregaron": 1,
          "esperados": 1
        }
      ]
    },
    {
      "id": "cmx5mtwwm000kgpijlbcvhhdf",
      "nombre": "Metodología de la Investigación",
      "actividades": []
    }
  ]
}

// GET actividades/:id (coordinador)
export const actividadGestion: unknown = {
  "actividad": {
    "id": "cmx6gnja000035fij3kxvcmr4",
    "titulo": "Ensayo de prueba HTTP",
    "estado": "publicada",
    "disponibilidad": "abierta",
    "fechaPublicacion": {
      "iso": "2026-12-02T18:24:00.000Z",
      "texto": "02/12/2026 13:24",
      "local": "2026-12-02T13:24"
    },
    "fechaVencimiento": {
      "iso": "2026-12-05T18:29:00.000Z",
      "texto": "05/12/2026 13:29",
      "local": "2026-12-05T13:29"
    },
    "intentosMaximos": 2,
    "modalidad": "individual",
    "conjunto": null,
    "version": 2,
    "totalAdjuntos": 0,
    "entregaron": 1,
    "esperados": 1,
    "asignatura": {
      "id": "cmx5mtwwi000jgpijfg1vmf7n",
      "nombre": "Redacción Académica"
    },
    "curso": {
      "id": "69749354-b854-4440-80f1-433c31b5573e",
      "nombre": "Curso preparatorio de Gestión Pública 2026-II (en curso)",
      "estado": "en_curso",
      "estadoEtiqueta": "En curso"
    },
    "soloLectura": true,
    "descripcion": "Prueba de humo. Datos ficticios.",
    "instrucciones": null,
    "creadoPor": "Andrés Villacís",
    "creadoEn": "2026-12-02T18:29:56.184Z",
    "actualizadaEn": {
      "iso": "2026-12-02T18:29:56.290Z",
      "texto": "02/12/2026 13:29",
      "local": "2026-12-02T13:29"
    },
    "adjuntos": [],
    "permisos": {
      "gestion": false,
      "libre": false,
      "motivoObligatorio": false,
      "fechas": false,
      "modalidadYConjunto": false,
      "bajarIntentos": false,
      "publicar": false,
      "retirarPublicacion": false,
      "borrar": false
    },
    "avisos": [],
    "totalIntentos": 1,
    "historial": [
      {
        "version": 2,
        "cambiadoEn": {
          "iso": "2026-12-02T18:29:56.296Z",
          "texto": "02/12/2026 13:29",
          "local": "2026-12-02T13:29"
        },
        "cambiadoPor": "Andrés Villacís",
        "motivo": null,
        "campos": [
          "estado"
        ]
      },
      {
        "version": 1,
        "cambiadoEn": {
          "iso": "2026-12-02T18:29:56.187Z",
          "texto": "02/12/2026 13:29",
          "local": "2026-12-02T13:29"
        },
        "cambiadoPor": "Andrés Villacís",
        "motivo": null,
        "campos": [
          "estado",
          "titulo",
          "adjuntos",
          "modalidad",
          "conjuntoId",
          "descripcion",
          "instrucciones",
          "intentosMaximos",
          "fechaPublicacion",
          "fechaVencimiento"
        ]
      }
    ],
    "registroDisponibilidad": [
      {
        "tipo": "abierta",
        "ciclo": 1,
        "efectivoEn": {
          "iso": "2026-12-02T18:24:00.000Z",
          "texto": "02/12/2026 13:24",
          "local": "2026-12-02T13:24"
        },
        "registradoEn": "2026-12-02T18:29:56.295Z",
        "origen": "sistema",
        "actor": null,
        "motivo": null
      },
      {
        "tipo": "publicada",
        "ciclo": 1,
        "efectivoEn": {
          "iso": "2026-12-02T18:29:56.288Z",
          "texto": "02/12/2026 13:29",
          "local": "2026-12-02T13:29"
        },
        "registradoEn": "2026-12-02T18:29:56.294Z",
        "origen": "usuario",
        "actor": "Andrés Villacís",
        "motivo": null
      }
    ]
  }
}

// GET actividades/:id/entregas (coordinador)
export const entregasGestion: unknown = {
  "actividad": {
    "id": "cmx6gnja000035fij3kxvcmr4",
    "titulo": "Ensayo de prueba HTTP",
    "asignaturaId": "cmx5mtwwi000jgpijfg1vmf7n",
    "modalidad": "individual",
    "disponibilidad": "abierta",
    "fechaVencimiento": {
      "iso": "2026-12-05T18:29:00.000Z",
      "texto": "05/12/2026 13:29",
      "local": "2026-12-05T13:29"
    },
    "intentosMaximos": 2,
    "conjunto": null
  },
  "curso": {
    "id": "69749354-b854-4440-80f1-433c31b5573e",
    "nombre": "Curso preparatorio de Gestión Pública 2026-II (en curso)",
    "estado": "en_curso",
    "estadoEtiqueta": "En curso"
  },
  "totales": {
    "esperados": 1,
    "entregaron": 1,
    "faltan": 0
  },
  "sujetos": [
    {
      "tipo": "estudiante",
      "matriculaId": "cmx5lk8wj000mcrijyd2ai32y",
      "grupoId": null,
      "nombre": "Gutiérrez Ramos Valeria",
      "correo": "valeria.gutierrez@correo.example",
      "integrantes": [],
      "entregaId": "7eeb6dd7-bf5a-4e0d-8174-4f8f32bfbf03",
      "retirado": false,
      "grupoArchivado": false,
      "estado": "entregada",
      "intentosUsados": 1,
      "intentosPermitidos": 2,
      "ultimoEnvio": {
        "intentoId": "cmx6gnjeu000a5fijwm590mvy",
        "numero": 1,
        "enviadoEn": {
          "iso": "2026-12-02T18:29:56.338Z",
          "texto": "02/12/2026 13:29",
          "local": "2026-12-02T13:29"
        },
        "enviadoPor": {
          "nombres": "Valeria",
          "apellidos": "Gutiérrez Ramos",
          "correo": "valeria.gutierrez@correo.example"
        }
      }
    }
  ],
  "sinGrupo": [],
  "gruposPorDebajoDelMinimo": []
}
