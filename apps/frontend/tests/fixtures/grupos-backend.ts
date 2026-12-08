// Respuestas REALES del backend (GET tutor/asignaturas/:id/conjuntos-grupos, GET mi-curso/grupos, GET cursos/:id/grupos, GET tutor/grupos),
// copiadas del seed local (02/12/2026). SINCRONIZAR cuando cambie la forma de grupos.service.ts: volver a pedirlas con curl y pegarlas aquí.
// Tipadas como unknown a propósito: los adaptadores y el tipado no deben "adivinar" la forma.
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
          "totalConjuntos": 2
        }
      ]
    }
  ]
}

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
  "conjuntos": [
    {
      "id": "cmx68i0ze000if6ij5kxavgkt",
      "asignaturaId": "cmx5mtwwi000jgpijfg1vmf7n",
      "nombre": "Grupos de lectura",
      "descripcion": "Conjunto manual de ejemplo. Datos ficticios.",
      "modo": "manual",
      "inscripcionAbierta": false,
      "fechaLimiteInscripcion": null,
      "inscripcionVencida": false,
      "archivado": false,
      "archivadoEn": null,
      "grupos": [
        {
          "id": "cmx68i0zk000jf6ijmcbi7osn",
          "nombre": "Grupo 1",
          "orden": 1,
          "capacidadMaxima": 5,
          "capacidadMinima": 2,
          "totalIntegrantes": 0,
          "plazasLibres": 5,
          "porDebajoDelMinimo": true,
          "archivado": false,
          "archivadoEn": null,
          "integrantes": []
        },
        {
          "id": "cmx68i0zk000kf6ij98hstxxv",
          "nombre": "Grupo 2",
          "orden": 2,
          "capacidadMaxima": 5,
          "capacidadMinima": 2,
          "totalIntegrantes": 1,
          "plazasLibres": 4,
          "porDebajoDelMinimo": true,
          "archivado": false,
          "archivadoEn": null,
          "integrantes": [
            {
              "pertenenciaId": "cmx695u8c00017xijw8v2guta",
              "matriculaId": "cmx5lk8wj000mcrijyd2ai32y",
              "nombres": "Valeria",
              "apellidos": "Gutiérrez Ramos",
              "correo": "valeria.gutierrez@correo.example",
              "desde": "2026-12-02T15:00:13.259Z",
              "origen": "tutor",
              "motivo": "Prueba de navegador: mover"
            }
          ]
        }
      ],
      "sinGrupo": [],
      "historial": [
        {
          "id": "cmx68i0zw000mf6ijj2kuiobf",
          "grupoId": "cmx68i0zk000jf6ijmcbi7osn",
          "grupo": "Grupo 1",
          "matriculaId": "cmx5lk8wj000mcrijyd2ai32y",
          "nombres": "Valeria",
          "apellidos": "Gutiérrez Ramos",
          "correo": "valeria.gutierrez@correo.example",
          "desde": "2026-11-16T15:00:00.000Z",
          "hasta": "2026-12-02T15:00:13.255Z",
          "origen": "tutor",
          "causaFin": "movido",
          "motivoInicio": "Equilibrar los grupos. Datos ficticios.",
          "motivoFin": "Prueba de navegador: mover",
          "registradoPor": "Lucía Quishpe",
          "finalizadoPor": "Andrés Villacís"
        },
        {
          "id": "cmx68i0zp000lf6ijtkrghymx",
          "grupoId": "cmx68i0zk000kf6ij98hstxxv",
          "grupo": "Grupo 2",
          "matriculaId": "cmx5lk8wj000mcrijyd2ai32y",
          "nombres": "Valeria",
          "apellidos": "Gutiérrez Ramos",
          "correo": "valeria.gutierrez@correo.example",
          "desde": "2026-11-09T15:00:00.000Z",
          "hasta": "2026-11-16T15:00:00.000Z",
          "origen": "tutor",
          "causaFin": "movido",
          "motivoInicio": null,
          "motivoFin": "Equilibrar los grupos. Datos ficticios.",
          "registradoPor": "Lucía Quishpe",
          "finalizadoPor": "Lucía Quishpe"
        }
      ]
    },
    {
      "id": "cmx68i101000nf6ijmf0pskzv",
      "asignaturaId": "cmx5mtwwi000jgpijfg1vmf7n",
      "nombre": "Grupos del ensayo final",
      "descripcion": "Inscripción abierta de ejemplo: cada estudiante elige un grupo. Datos ficticios.",
      "modo": "inscripcion",
      "inscripcionAbierta": true,
      "fechaLimiteInscripcion": null,
      "inscripcionVencida": false,
      "archivado": false,
      "archivadoEn": null,
      "grupos": [
        {
          "id": "cmx68i102000of6ijayoyb4x1",
          "nombre": "Grupo 1",
          "orden": 1,
          "capacidadMaxima": 3,
          "capacidadMinima": null,
          "totalIntegrantes": 0,
          "plazasLibres": 3,
          "porDebajoDelMinimo": false,
          "archivado": false,
          "archivadoEn": null,
          "integrantes": []
        },
        {
          "id": "cmx68i102000pf6ijo0g2eium",
          "nombre": "Grupo 2",
          "orden": 2,
          "capacidadMaxima": 3,
          "capacidadMinima": null,
          "totalIntegrantes": 1,
          "plazasLibres": 2,
          "porDebajoDelMinimo": false,
          "archivado": false,
          "archivadoEn": null,
          "integrantes": [
            {
              "pertenenciaId": "cmx696yig00047xijkuyjm35j",
              "matriculaId": "cmx5lk8wj000mcrijyd2ai32y",
              "nombres": "Valeria",
              "apellidos": "Gutiérrez Ramos",
              "correo": "valeria.gutierrez@correo.example",
              "desde": "2026-12-02T15:01:05.463Z",
              "origen": "inscripcion",
              "motivo": null
            }
          ]
        },
        {
          "id": "cmx68i102000qf6ije58memj2",
          "nombre": "Grupo 3",
          "orden": 3,
          "capacidadMaxima": 3,
          "capacidadMinima": null,
          "totalIntegrantes": 0,
          "plazasLibres": 3,
          "porDebajoDelMinimo": false,
          "archivado": false,
          "archivadoEn": null,
          "integrantes": []
        }
      ],
      "sinGrupo": [],
      "historial": []
    }
  ]
}

export const misGrupos: unknown = {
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
          "conjuntos": [
            {
              "id": "cmx68i0ze000if6ij5kxavgkt",
              "nombre": "Grupos de lectura",
              "descripcion": "Conjunto manual de ejemplo. Datos ficticios.",
              "modo": "manual",
              "inscripcionAbierta": false,
              "fechaLimiteInscripcion": null,
              "inscripcionVencida": false,
              "puedeUnirse": false,
              "miGrupo": {
                "id": "cmx68i0zk000kf6ij98hstxxv",
                "nombre": "Grupo 2",
                "capacidadMaxima": 5,
                "capacidadMinima": 2,
                "totalIntegrantes": 1,
                "companeros": []
              },
              "gruposDisponibles": []
            },
            {
              "id": "cmx68i101000nf6ijmf0pskzv",
              "nombre": "Grupos del ensayo final",
              "descripcion": "Inscripción abierta de ejemplo: cada estudiante elige un grupo. Datos ficticios.",
              "modo": "inscripcion",
              "inscripcionAbierta": true,
              "fechaLimiteInscripcion": null,
              "inscripcionVencida": false,
              "puedeUnirse": false,
              "miGrupo": {
                "id": "cmx68i102000pf6ijo0g2eium",
                "nombre": "Grupo 2",
                "capacidadMaxima": 3,
                "capacidadMinima": null,
                "totalIntegrantes": 1,
                "companeros": []
              },
              "gruposDisponibles": []
            }
          ]
        }
      ]
    }
  ]
}

export const cursoGrupos: unknown = {
  "curso": {
    "id": "69749354-b854-4440-80f1-433c31b5573e",
    "nombre": "Curso preparatorio de Gestión Pública 2026-II (en curso)",
    "estado": "en_curso",
    "estadoEtiqueta": "En curso"
  },
  "asignaturas": [
    {
      "id": "cmx5mtwwi000jgpijfg1vmf7n",
      "nombre": "Redacción Académica",
      "conjuntos": [
        {
          "id": "cmx68i0ze000if6ij5kxavgkt",
          "asignaturaId": "cmx5mtwwi000jgpijfg1vmf7n",
          "nombre": "Grupos de lectura",
          "descripcion": "Conjunto manual de ejemplo. Datos ficticios.",
          "modo": "manual",
          "inscripcionAbierta": false,
          "fechaLimiteInscripcion": null,
          "inscripcionVencida": false,
          "archivado": false,
          "archivadoEn": null,
          "grupos": [
            {
              "id": "cmx68i0zk000jf6ijmcbi7osn",
              "nombre": "Grupo 1",
              "orden": 1,
              "capacidadMaxima": 5,
              "capacidadMinima": 2,
              "totalIntegrantes": 0,
              "plazasLibres": 5,
              "porDebajoDelMinimo": true,
              "archivado": false,
              "archivadoEn": null,
              "integrantes": []
            },
            {
              "id": "cmx68i0zk000kf6ij98hstxxv",
              "nombre": "Grupo 2",
              "orden": 2,
              "capacidadMaxima": 5,
              "capacidadMinima": 2,
              "totalIntegrantes": 1,
              "plazasLibres": 4,
              "porDebajoDelMinimo": true,
              "archivado": false,
              "archivadoEn": null,
              "integrantes": [
                {
                  "pertenenciaId": "cmx695u8c00017xijw8v2guta",
                  "matriculaId": "cmx5lk8wj000mcrijyd2ai32y",
                  "nombres": "Valeria",
                  "apellidos": "Gutiérrez Ramos",
                  "correo": "valeria.gutierrez@correo.example",
                  "desde": "2026-12-02T15:00:13.259Z",
                  "origen": "tutor",
                  "motivo": "Prueba de navegador: mover"
                }
              ]
            }
          ],
          "sinGrupo": [],
          "historial": [
            {
              "id": "cmx68i0zw000mf6ijj2kuiobf",
              "grupoId": "cmx68i0zk000jf6ijmcbi7osn",
              "grupo": "Grupo 1",
              "matriculaId": "cmx5lk8wj000mcrijyd2ai32y",
              "nombres": "Valeria",
              "apellidos": "Gutiérrez Ramos",
              "correo": "valeria.gutierrez@correo.example",
              "desde": "2026-11-16T15:00:00.000Z",
              "hasta": "2026-12-02T15:00:13.255Z",
              "origen": "tutor",
              "causaFin": "movido",
              "motivoInicio": "Equilibrar los grupos. Datos ficticios.",
              "motivoFin": "Prueba de navegador: mover",
              "registradoPor": "Lucía Quishpe",
              "finalizadoPor": "Andrés Villacís"
            },
            {
              "id": "cmx68i0zp000lf6ijtkrghymx",
              "grupoId": "cmx68i0zk000kf6ij98hstxxv",
              "grupo": "Grupo 2",
              "matriculaId": "cmx5lk8wj000mcrijyd2ai32y",
              "nombres": "Valeria",
              "apellidos": "Gutiérrez Ramos",
              "correo": "valeria.gutierrez@correo.example",
              "desde": "2026-11-09T15:00:00.000Z",
              "hasta": "2026-11-16T15:00:00.000Z",
              "origen": "tutor",
              "causaFin": "movido",
              "motivoInicio": null,
              "motivoFin": "Equilibrar los grupos. Datos ficticios.",
              "registradoPor": "Lucía Quishpe",
              "finalizadoPor": "Lucía Quishpe"
            }
          ]
        },
        {
          "id": "cmx68i101000nf6ijmf0pskzv",
          "asignaturaId": "cmx5mtwwi000jgpijfg1vmf7n",
          "nombre": "Grupos del ensayo final",
          "descripcion": "Inscripción abierta de ejemplo: cada estudiante elige un grupo. Datos ficticios.",
          "modo": "inscripcion",
          "inscripcionAbierta": true,
          "fechaLimiteInscripcion": null,
          "inscripcionVencida": false,
          "archivado": false,
          "archivadoEn": null,
          "grupos": [
            {
              "id": "cmx68i102000of6ijayoyb4x1",
              "nombre": "Grupo 1",
              "orden": 1,
              "capacidadMaxima": 3,
              "capacidadMinima": null,
              "totalIntegrantes": 0,
              "plazasLibres": 3,
              "porDebajoDelMinimo": false,
              "archivado": false,
              "archivadoEn": null,
              "integrantes": []
            },
            {
              "id": "cmx68i102000pf6ijo0g2eium",
              "nombre": "Grupo 2",
              "orden": 2,
              "capacidadMaxima": 3,
              "capacidadMinima": null,
              "totalIntegrantes": 1,
              "plazasLibres": 2,
              "porDebajoDelMinimo": false,
              "archivado": false,
              "archivadoEn": null,
              "integrantes": [
                {
                  "pertenenciaId": "cmx696yig00047xijkuyjm35j",
                  "matriculaId": "cmx5lk8wj000mcrijyd2ai32y",
                  "nombres": "Valeria",
                  "apellidos": "Gutiérrez Ramos",
                  "correo": "valeria.gutierrez@correo.example",
                  "desde": "2026-12-02T15:01:05.463Z",
                  "origen": "inscripcion",
                  "motivo": null
                }
              ]
            },
            {
              "id": "cmx68i102000qf6ije58memj2",
              "nombre": "Grupo 3",
              "orden": 3,
              "capacidadMaxima": 3,
              "capacidadMinima": null,
              "totalIntegrantes": 0,
              "plazasLibres": 3,
              "porDebajoDelMinimo": false,
              "archivado": false,
              "archivadoEn": null,
              "integrantes": []
            }
          ],
          "sinGrupo": [],
          "historial": []
        }
      ]
    }
  ]
}

