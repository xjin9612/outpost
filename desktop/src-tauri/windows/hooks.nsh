; 移除程式時刪除可以重新下載的 Ubuntu 映像檔。資料夾裡有其他東西時保留，例如使用者裝在這裡的 WSL。
; 安裝新版之前的移除不算：安裝程式以 _?= 執行，這時移除程式留在安裝資料夾；使用者自己移除時，它先複製到暫存資料夾
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
  ${AndIf} $EXEDIR != $INSTDIR
    Delete "$LOCALAPPDATA\outpost\images\*.wsl"
    Delete "$LOCALAPPDATA\outpost\images\*.part"
    RMDir "$LOCALAPPDATA\outpost\images"
  ${EndIf}
!macroend
