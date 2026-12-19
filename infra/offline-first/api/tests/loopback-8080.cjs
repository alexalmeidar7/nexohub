const net=require("node:net");
const original=net.Server.prototype.listen;
net.Server.prototype.listen=function(port,host,...args){
  if([0,8080].includes(Number(port))&&host==="127.0.0.1")return original.call(this,8080,"127.0.0.2",...args);
  if(typeof port==="string"&&port.startsWith("\\\\.\\pipe\\"))return original.apply(this,arguments);
  throw Error("only isolated loopback 8080 allowed");
};
const connect=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args){
 const first=Array.isArray(args[0])?args[0][0]:typeof args[0]==="object"?args[0]:net._normalizeArgs(args)[0];
 if(first?.path)return connect.apply(this,args);
 if(!["127.0.0.1","127.0.0.2"].includes(first?.host))throw Error("outbound traffic blocked in test");
 if(Number(first.port)===8080){
   first.host="127.0.0.2";
   if(typeof args[0]==="number")args[1]="127.0.0.2";
 }
 return connect.apply(this,args);
};
