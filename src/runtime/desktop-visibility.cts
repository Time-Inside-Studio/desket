// Visibility recovery never shows a window the user or a scene has hidden.
function configureRendering(app,args=process.argv){
  if(args.includes('--software-rendering'))app.disableHardwareAcceleration();
}
function setTopmost(window,top,platform=process.platform){
  // The lower floating level can remain behind fullscreen/topmost surfaces on
  // Windows. Reconcile native demotion rather than trusting Chromium's cache.
  if(top&&!window.isAlwaysOnTop())window.setAlwaysOnTop(false);
  window.setAlwaysOnTop(!!top,platform==='win32'?'screen-saver':'floating');
}
function recoverWindow(window,top){
  if(!window||window.isDestroyed()||!window.isVisible()||window.isMinimized())return false;
  if(top)window.moveTop(); // Reorder without activating or taking keyboard focus.
  setTopmost(window,top);
  if(!window.webContents.isDestroyed()){
    window.webContents.invalidate();
    window.webContents.send('pet:repaint');
  }
  return true;
}
module.exports={configureRendering,setTopmost,recoverWindow};
