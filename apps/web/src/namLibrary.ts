import { create } from 'zustand'
import { readNamFile, type NamInfo } from '@freton/audio-engine'
import { localFileLibrary } from './localFileLibrary'

export const useNamLibrary = create<{ models: NamInfo[] }>(() => ({ models: [] }))
const models = localFileLibrary<NamInfo>('freton-nam-library', 'models')

export async function refreshModels() {
  useNamLibrary.setState({ models: await models.list() })
}

export async function addModel(file: File) {
  const { info } = await readNamFile(file)
  const saved = await models.add(info, file)
  await refreshModels()
  return saved
}

export function readModelFile(model: NamInfo) {
  return models.read(model, '저장된 모델 파일을 찾을 수 없습니다. 원본을 다시 추가하세요.')
}

export async function deleteModel(sha256: string) {
  await models.remove(sha256)
  await refreshModels()
}
