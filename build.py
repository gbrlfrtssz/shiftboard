import os
core=open('src/core.js').read()
os.makedirs('dist',exist_ok=True)
html=open('src/app.html').read().replace('/*__CORE__*/',core)
open('dist/index.html','w').write(html)
gs=core+'\n'+open('src/backend.gs.js').read()
open('dist/Code.gs','w').write(gs)
print('built', len(html), len(gs))
