import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  loadProjectLibrary,
  restoreProjectLibraryFromBackup,
  saveProjectLibrary,
  type ProjectLibraryState,
} from "./project-store";

export async function loadStoredProjectLibrary() {
  return loadProjectLibrary(AsyncStorage);
}

export async function saveStoredProjectLibrary(state: ProjectLibraryState) {
  return saveProjectLibrary(state, AsyncStorage);
}

export async function restoreStoredProjectLibraryBackup() {
  return restoreProjectLibraryFromBackup(AsyncStorage);
}
