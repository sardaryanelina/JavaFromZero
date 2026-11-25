// require() loads the Express package we installed using npm.
const express = require("express");

// This creates an Express application that will handle requests from the browser.
const app = express();

// A port identifies where our server listens for incoming connections on the computer.
const PORT = 3000;

// app.use() registers functionality that Express uses when handling requests
// express.static() allows Express to serve files such as HTML, CSS, JavaScript, and images.
// __dirname means the directory containing server.js, which is currently JavaFromZero folder
app.use(express.static(__dirname));

// app.listen() starts the server. The arrow function () => { ... } runs when the server starts listening.
app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});