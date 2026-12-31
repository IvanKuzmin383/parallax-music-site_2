import { storageRoot } from "./storage-root"

/** Определяет корень хранилища без создания каталогов и чтения документов. */
export const getKycBasePath = storageRoot("kyc")
