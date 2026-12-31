import "xlsx"

// Используем типы из установленного пакета. Для вывода в буфер Node.js
// уточняем результат перегрузкой, сохраняя остальные типы и методы библиотеки.
declare module "xlsx" {
  export function write(data: WorkBook, opts: WritingOptions & { type: "buffer" }): Buffer
}
