const { contextBridge } = require('electron')

const apiUrlArgument = process.argv.find((argument) => argument.startsWith('--retail-crm-api-url='))
const apiUrl = apiUrlArgument?.slice('--retail-crm-api-url='.length)

contextBridge.exposeInMainWorld('retailCrmDesktop', { apiUrl })
