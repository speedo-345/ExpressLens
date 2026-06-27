const fs = require('fs');
const file = 'e:/CODING/MYPROJECTS/ExpressLens/expresslens/backend/index.js';
let content = fs.readFileSync(file, 'utf8');
const searchStr = \    layer.route.stack.forEach((routeLayer) => {
      const method = routeLayer.method.toUpperCase();
      const handler = routeLayer.handle;
      const rawCodeString = handler.toString();

      routes.push({
        method,
        path: routePath,
        rawCodeString,
        id: \\\\\\_\\\\\\\,,
      });
    });\;
const replaceStr = \    const methodsMap = {};

    layer.route.stack.forEach((routeLayer) => {
      const method = routeLayer.method.toUpperCase();
      const handlerStr = routeLayer.handle.toString();
      
      if (!methodsMap[method]) {
        methodsMap[method] = {
          rawCodeString: handlerStr,
          isFileRoute: handlerStr.includes('req.file') || handlerStr.includes('req.files') || routeLayer.handle.name === 'multerMiddleware'
        };
      } else {
        methodsMap[method].rawCodeString += '\\n\\n// Next Middleware\\n' + handlerStr;
        if (handlerStr.includes('req.file') || handlerStr.includes('req.files') || routeLayer.handle.name === 'multerMiddleware') {
          methodsMap[method].isFileRoute = true;
        }
      }
    });

    Object.keys(methodsMap).forEach(method => {
      routes.push({
        method,
        path: routePath,
        rawCodeString: methodsMap[method].rawCodeString,
        isFileRoute: methodsMap[method].isFileRoute,
        id: \\\\\\_\\\\\\\,,
      });
    });\;

content = content.replace(searchStr, replaceStr);
fs.writeFileSync(file, content);
console.log('done');
