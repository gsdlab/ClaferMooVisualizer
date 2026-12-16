/*
Copyright (C) 2012 - 2014 Alexander Murashkin, Neil Redman <http://gsd.uwaterloo.ca>

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies
of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
var url = require("url");
var fs = require("fs");
var path = require('path');
var express = require('express');
var spawn = require('child_process').spawn;    

var config = require('./config.json');
var backendConfig = require('./Backends/backends.json');
var formatConfig = require('./Formats/formats.json');

var lib = require("./commons/common_lib");
var core = require("./commons/core_lib");
var crypto = require('crypto'); // for getting hashes

/*  Rate Limiter */
//var rate            = require('express-rate/lib/rate'),
//  redis     = require('redis'),
//  client      = redis.createClient();

//var redisHandler = new rate.Redis.RedisRateHandler({client: client});
//var commandMiddleware = rate.middleware({handler: redisHandler, interval: config.commandLimitingRate.interval, limit: config.commandLimitingRate.limit}); // limiting command sending
//var pollingMiddleware = rate.middleware({handler: redisHandler, interval: config.pollingLimitingRate.interval, limit: config.pollingLimitingRate.limit}); // limiting polling
//var fileMiddleware = rate.middleware({handler: redisHandler, interval: config.fileRequestLimitingRate.interval, limit: config.fileRequestLimitingRate.limit}); // limiting requesting files

/* ----- */

var port = config.port;

var server = express();

lib.configureServer(server);

//-------------------------------------------------
// Standard GET request
//-------------------------------------------------
// Response: File contents
server.get('/', /*fileMiddleware, */function(req, res) {
    res.writeHead(200, { "Content-Type": "text/html"});    
    res.end(lib.getMainHTML());

});

//server.get('/commons/Client/:file', function(req, res) {
//    res.sendfile('commons/Client/' + req.params.file);
//});

//server.get('/commons/Client/modules/:file', function(req, res) {
//    res.sendfile('commons/Client/modules/' + req.params.file);
//});

//-------------------------------------------------
// File requests
//-------------------------------------------------

server.get('/Examples/:file', /*fileMiddleware,*/ function(req, res) {
    res.sendFile('Examples/' + req.params.file, { root: __dirname });
});

server.get('/Backends/:file', /*fileMiddleware,*/ function(req, res) {
    res.sendFile('Backends/' + req.params.file, { root: __dirname });
});

server.get('/Formats/:file', /*fileMiddleware,*/ function(req, res) {
    res.sendFile('Formats/' + req.params.file, { root: __dirname });
});

server.get('/htmlwrapper', /*fileMiddleware,*/ function(req, res) {
    res.sendFile("commons/Client/compiler_html_wrapper.html", { root: __dirname });
});

//------------------- save format request --------------------------
server.get('/saveformat', /*fileMiddleware,*/ function(req, res) {
    
    if (!req.query.windowKey)
    {
        res.writeHead(400, { "Content-Type": "text/plain"});
        res.end("Error: No session");
        return;
    }

    core.logSpecific("Save format request", req.query.windowKey);

    var process = core.getProcess(req.query.windowKey);
    if (process == null)
    {
        res.writeHead(400, { "Content-Type": "text/html"});    
        res.end("process_not_found");        
        return;
    }

    var formatId = req.query.fileid;
    var found = false;
    var result = null;
    var suffix = "";
            // looking for a backend

    for (var j = 0; j < process.compiled_formats.length; j++)
    {
        if (process.compiled_formats[j].id == formatId)
        {
            found = true;
            result = process.compiled_formats[j].result;
            suffix = process.compiled_formats[j].fileSuffix;
            break;
        }
    }

    if (!found)
    {
        core.logSpecific("Error: Format was not found within the process", req.query.windowKey);
        res.writeHead(400, { "Content-Type": "text/html"});    
        res.end("Error: Could not find the format within a process data by its submitted id");
        return;
    }
        
    res.writeHead(200, { "Content-Type": "text/plain",
                                 "Content-Disposition": "attachment; filename=compiled" + suffix});
    res.end(result);
});

//------------------- save instances request --------------------------
server.post('/saveinstances', /*commandMiddleware,*/ function(req, res, next) {
    var process = core.getProcess(req.body.windowKey);
    if (process != null)
    {
        core.logSpecific("Returning instances file", req.body.windowKey);
        res.writeHead(200, { "Content-Type": "text/plain",
                         "Content-Disposition": "attachment; filename=instances.cfr.data"});
        res.end(req.body.data);
    }
    else
    {
        res.status(404).send("Sorry can't find your session. Please re-compile your file to start a new one");        
    }
});



/*
 * "Compile" command
 * This is related to any time of submissions done using the Input view: compiling a file, example or text, etc.
 */

function runOptimization(process)
{
    var key = process.windowKey;
    var process = core.getProcess(key);
    var backendId = process.optimization_backend;
    core.logSpecific("Backend: " + backendId, key);

    // looking for a backend
    var backend = core.getBackend(backendId);
    if (!backend)
    {
        core.logSpecific("Error: Backend was not found", key);
        res.writeHead(400, { "Content-Type": "text/html"});
        res.end("Error: Could not find the backend by its submitted id.");
        return;
    }

    // looking for a format
    var format = core.getFormat(backend.accepted_format);
    if (!format)
    {
        core.logSpecific("Error: Required format was not found", key);
        res.writeHead(400, { "Content-Type": "text/html"});
        res.end("Error: Could not find the required file format.");
        return;
    }

    core.logSpecific(backend.id + " ==> " + format.id, key);
    process.mode_completed = false;


    var found = false;
    var file_contents = null;
    var suffix = "";

    for (var j = 0; j < process.compiled_formats.length; j++)
    {
        if (process.compiled_formats[j].id == format.id)
        {
            found = true;
            file_contents = process.compiled_formats[j].result;
            suffix = process.compiled_formats[j].fileSuffix;
            break;
        }
    }

    var source_contents = file_contents;

    // the cache is keyed by the whole model, its imports included, which its rich explicit model has
    for (var j = 0; j < process.compiled_formats.length; j++)
    {
        if (process.compiled_formats[j].id == "rich_explicit_clafer" && process.compiled_formats[j].message == "OK")
            file_contents = process.compiled_formats[j].result;
    }

    if (!found)
    {
        core.logSpecific("Error: Required format result was not found", key);
        res.writeHead(400, { "Content-Type": "text/html"});
        res.end("Error: Could not find the required file format result.");
        return;
    }

    if (process.cacheEnabled)
    {
        var cache_folder = __dirname + "/cache/";
        // Solver settings and source //# OPTIONS change the feasible set and Pareto front.
        // Version the key so caches made without those settings are not reused.
        var cacheInput = JSON.stringify({
            version: 2,
            source: source_contents,
            model: file_contents,
            backend: backend,
            maxInt: process.optimizerMaxInt || "",
            scope: process.optimizerScope || "",
            cores: process.optimizerCores || "",
            limit: process.optimizerLimit || ""
        });
        var hash = crypto.createHash('md5').update(cacheInput).digest("hex");
        var cache_file_name = cache_folder + hash + "_" + process.optimization_backend + ".json";
        process.cache_file_name = cache_file_name;
        core.logSpecific("Cache file name: " + process.cache_file_name, process.windowKey);                


        core.logSpecific("Checking Cache...", process.windowKey);
        
        if (fs.existsSync(process.cache_file_name)) // cache hit
        {
            core.logSpecific("Cache FOUND, returning.", process.windowKey);

            process.freshData = fs.readFileSync(cache_file_name).toString(); 
            process.mode_completed = true;
            process.loadedFromCache = true;
            process.code = 0;
            process.completed = true;
            process.tool = null;
            return;
        }
        else
        {
            core.logSpecific("Cache not found.", process.windowKey);
        }
    }

    var fileAndPathReplacement = [
            {
                "needle": "$dirname$", 
                "replacement": __dirname + "/Backends"
            },
            {
                "needle": "$filepath$", 
                "replacement": path.basename(process.file) + format.file_suffix
            }
        ];

    var args = core.replaceTemplateList(backend.tool_args, fileAndPathReplacement);
    if (format.file_suffix == ".cfr") // the tool reads the model and its imports
        args = lib.importArgs(process).concat(args);

    if (backend.optimization_options)
    {
        args = core.buildArg(args, backend.optimization_options.set_int_scope, process.optimizerMaxInt);
        args = core.buildArg(args, backend.optimization_options.set_default_scope, process.optimizerScope);
        args = core.buildArg(args, backend.optimization_options.cores, process.optimizerCores);
        args = core.buildArg(args, backend.optimization_options.limit, process.optimizerLimit);
    }

    var toolPath = core.replaceTemplate(backend.tool, fileAndPathReplacement);

    core.logSpecific(args, key);
    process.ig_args = toolPath.replace(__dirname, "") + " " + args.join(" ").replace(process.file, "file").replace(__dirname, "");

    var target = process;
    var tool = spawn(toolPath, args, { cwd: target.folder });
    target.tool = tool;

    tool.stdin.on('error', function (err){
        core.logSpecific('Could not write to the backend: ' + err.message, key);
    });

    tool.on('error', function (err){
        core.logSpecific('ERROR: Cannot run the chosen backend. Please check whether it is installed and accessible.', key);
        if (core.getProcess(key) === target && target.tool === tool)
        {
            target.result = '{"message": "' + core.escapeJSON("Error: Cannot run the chosen backend") + '"}';
            target.completed = true;
            target.tool = null;
        }
    });

    tool.stdout.on("data", function (data)
    {
        if (core.getProcess(key) === target && target.tool === tool && !target.completed)
        {
            target.freshData += data;
        }
    });

    tool.stderr.on("data", function (data)
    {
        if (core.getProcess(key) === target && target.tool === tool && !target.completed)
        {
            target.freshError += data;
        }
    });

    tool.on("close", function (code)
    {
        if (core.getProcess(key) === target && target.tool === tool)
        {
            target.mode_completed = true;
            target.code = code;
            target.tool = null;
        }                
    });
}

server.post('/upload', /*commandMiddleware,*/ function(req, res, next) 
{
    lib.handleUploads(req, res, next, fileReady, false);

    function fileReady(process)
    {        
        var loadExampleInEditor = req.body.loadExampleInEditor;
        if (process.loadedViaURL)
        {
            loadExampleInEditor = true;
        }

        var options = [req.body.optimizerMaxInt, req.body.optimizerScope, req.body.optimizerCores, req.body.optimizerLimit];
        if (!options.every(core.isOptionalInteger) || (req.body.fileExt != ".data" && req.body.optimize && !core.getBackend(req.body.optimizationBackend)))
        {
            core.logSpecific("Rejected: invalid optimization options", req.body.windowKey);
            res.writeHead(400, { "Content-Type": "text/plain"});
            res.end("Invalid optimization options");
            return;
        }

        // read the contents of the uploaded file
        fs.readFile(process.file + req.body.fileExt, function (err, data) {

            if (err)
            {
                core.logSpecific("Error while reading the file: " + err, req.body.windowKey);
                res.writeHead(500, { "Content-Type": "text/plain"});
                res.end("Error while reading the file");
                return;
            }

            var file_contents;
            if(data)
                file_contents = data.toString();
            else
            {
                res.writeHead(500, { "Content-Type": "text/html"});
                res.end("Could not read the target file contents");
                return;
            }

            process.optimize = req.body.optimize; // if false, returns after the compilation
            process.cacheEnabled = req.body.useCache; // save the caching setting here
            process.loadedFromCache = false; 
            
            // if instance data is submitted
            if (req.body.fileExt == ".data")
            {
                core.logSpecific("Instances have been submitted, returning them...", req.body.windowKey);                

                process.instances = file_contents;
                process.code = 0;
                process.completed = true;
                process.instancesOnly = true;
                process.mode_completed = true;
                process.mode = "ig";
                core.timeoutProcessSetPing(process);

                res.writeHead(200, { "Content-Type": "text/html"});
                res.end("OK"); // just means the file has been sent sucessfully and started to processing
                return;
            }

            // else: Clafer file submitted 

            core.logSpecific("Compiling...", req.body.windowKey);

            var ss = "--ss=none";

            core.logSpecific(req.body.ss, req.body.windowKey);

            if (req.body.ss == "simple")
            {
                ss = "--ss=simple";
            }
            // else if (req.body.ss == "full")
            // {
            //     ss = "--ss=full";
            // }

            process.optimizerMaxInt = req.body.optimizerMaxInt;
            process.optimizerScope = req.body.optimizerScope;
            process.optimizerCores = req.body.optimizerCores;
            process.optimizerLimit = req.body.optimizerLimit;

            var specifiedArgs = [];
            var genericArgs = [ss, process.file + ".cfr"];

            if (loadExampleInEditor)
                process.model = file_contents;
            else
                process.model = "";

            process.optimization_backend = req.body.optimizationBackend;

            lib.runClaferCompiler(req.body.windowKey, specifiedArgs, genericArgs, function()
            {
                if (core.getProcess(req.body.windowKey) === process)
                {
                    process.mode_completed = true;
                }
            });

            core.timeoutProcessSetPing(process);

            res.writeHead(200, { "Content-Type": "text/html"});
            res.end("OK"); // we have to return a response right a way to avoid confusion.               
        });
    }
});

/* =============================================== */
// POLLING Requests
/* ------------------------------------------*/

/*
 * Handle Polling
 * The client will poll the server to get the latest updates or the final result
 * Polling is implemented to solve the browser timeout problem.
 * Moreover, this helps to control the execution of a tool: to stop, or to get intermediate results.
 * An alternative way might be to create a web socket
 */

server.post('/poll', /*pollingMiddleware,*/ function(req, res, next)
{
    var process = core.getProcess(req.body.windowKey);
    if (process == null)
    {
        res.writeHead(404, { "Content-Type": "application/json"});
        res.end('{"message": "Error: the requested process is not found."}');     
        // clearing part
        core.cleanProcesses();
        core.logSpecific("Client polled", req.body.windowKey);
        return;
    }

    if (req.body.command == "ping") // normal ping
    {               
        core.timeoutProcessClearPing(process);

        if (process.mode_completed) // the execution of the current mode is completed
        {
            if (process.mode == "compiler") // if the mode completed is compilation
            {      
                // finished compilation. Start optimization right a way.
//                console.log("COMPLETED COMPILER");

                var jsonObj = new Object();
                var compilerResult = JSON.parse(process.compiler_result);
                var compilationFailed = compilerResult.message !== "Success";
                var temporal = !compilationFailed && lib.isTemporalModel(process);

                if (compilationFailed)
                {
                    process.optimize = false;
                    jsonObj.model = process.model;
                    jsonObj.compilation_failed = true;
                    jsonObj.message = compilerResult.message;
                }
                else if (temporal)
                {
                    process.optimize = false;
                    jsonObj.model = process.model;
                    jsonObj.temporal = true;
                    jsonObj.message = "Error: " + lib.temporalModelMessage;
                }
                else if (process.optimize)
                {
                    jsonObj.message = "Working";
                }
                else
                {
                    jsonObj.model = process.model; // we return the model at this stage
                    jsonObj.message = "Compiled";
                }

                jsonObj.compiled_formats = process.compiled_formats;
                jsonObj.args = process.compiler_args;
                jsonObj.optimize = process.optimize;
                jsonObj.compiler_message = process.compiler_message;

                // transferring the XML file
                // core.logSpecific(process.file + '.xml', process.windowKey);
                // var xml = fs.readFileSync(process.file + '.xml');
                // jsonObj.compiler_claferXML = xml.toString();

                // transferring the JSON file

                
                core.logSpecific(process.file + '.json', process.windowKey);
                // Consume this compilation's collected output, never a stale or
                // missing file from an earlier request after a compile error.
                var jsonFormat = process.compiled_formats.find(function(format) { return format.id === "json"; });
                jsonObj.compiler_claferJSON = !compilationFailed && jsonFormat && jsonFormat.message === "OK"
                    ? jsonFormat.result : "";

                process.compiler_args = "";
                res.writeHead(200, { "Content-Type": "application/json"});
                res.end(JSON.stringify(jsonObj));

                if (process.optimize)
                {
                    core.timeoutProcessSetPing(process);
                    process.mode = "ig";
                    process.mode_completed = false;
                    runOptimization(process);
                }
            }
            else
            {
//                console.log("COMPLETED MOO");
                var jsonObj = new Object();
                jsonObj.optimize = process.optimize;

                if (process.instancesOnly)
                {
//                    console.log("returning instances...");
                    res.writeHead(200, { "Content-Type": "application/json"});
                    jsonObj.optimizer_message = "Instances successfully returned";
                    jsonObj.optimizer_instances = process.instances;
                    jsonObj.optimizer_instances_only = true;
                    res.end(JSON.stringify(jsonObj));
                }
                else
                {

                    var data_result = process.freshData;
                    process.freshData = "";

                    var error_result = process.freshError;
                    process.freshError = "";

                    core.logSpecific("Preparing to send the result...", process.windowKey);
                    
                    var code = process.code;

                    if (error_result.indexOf('Exception in thread "main"') > -1)
                    {
                        code = 1;
                    }

                    if (code === 0) 
                    {               
//                        console.log(data_result);
                        var instances = data_result; // data_result this may include extra text at the beginning or the end
                                                     // which should be trimmed on the client-side
                        
                        jsonObj.optimizer_message = "Backend successfully executed";
                        jsonObj.optimizer_instances_only = false;
                        jsonObj.optimizer_instances = instances;
                        jsonObj.optimizer_from_cache = process.loadedFromCache;

                        if (process.cacheEnabled && !process.loadedFromCache) // caching the results
                        {
                            fs.mkdir(path.dirname(process.cache_file_name), { recursive: true }, function(mkdirErr)
                            {
                                if (mkdirErr)
                                {
                                    core.logSpecific("Could not create cache directory: " + mkdirErr.message, process.windowKey);
                                    return;
                                }
                                fs.writeFile(process.cache_file_name, data_result, function(err)
                                {
                                    if (err)
                                    {
                                        core.logSpecific("Could not write cache: " + process.cache_file_name, process.windowKey);                    
                                    }
                                    else
                                    {
                                        core.logSpecific("The cache file successfully saved: " + process.cache_file_name, process.windowKey);
                                    }
                                });
                            });
                        }
                    }
                    else 
                    {
                        jsonObj.optimizer_message = 'Error, return code: ' + code + '\n' + error_result;
                        core.logSpecific(data_result, process.windowKey);
                    }

                    jsonObj.model = process.model;

                    if (code == 0)
                    {
                        res.writeHead(200, { "Content-Type": "application/json"});
                    }
                    else
                    {
                        res.writeHead(400, { "Content-Type": "application/json"});
                    }                

                    jsonObj.message = jsonObj.optimizer_message;

                    jsonObj.ig_args = process.ig_args;
                    process.ig_args = "";  

                    res.end(JSON.stringify(jsonObj));

                    // if mode is completed, then the tool is not busy anymore, so now it's time to 
                    // set inactivity timeout
                }

                core.timeoutProcessClearInactivity(process);
                core.timeoutProcessSetInactivity(process);
            }

        }   
        else // still working
        {
//            console.log("WORKING");
            core.timeoutProcessSetPing(process);

            res.writeHead(200, { "Content-Type": "application/json"});
            var jsonObj = new Object();
            jsonObj.message = "Working";
            jsonObj.args = process.compiler_args;
            process.compiler_args = "";

            jsonObj.ig_args = process.ig_args;
            process.ig_args = "";  

            res.end(JSON.stringify(jsonObj));

//            console.log(jsonObj.message);
        }
    }
    else // if it is cancel
    {
        process.toKill = true;
        core.timeoutProcessClearPing(process);

        // starting inactivity timer
        core.timeoutProcessClearInactivity(process);
        core.timeoutProcessSetInactivity(process);

        res.writeHead(200, { "Content-Type": "application/json"});

        var jsonObj = new Object();
        jsonObj.message = "Cancelled";
        jsonObj.scopes = "";
        jsonObj.compiler_message = "Cancelled";
        jsonObj.completed = true;
        res.end(JSON.stringify(jsonObj));

        core.logSpecific("Cancelled: " + process.toKill, req.body.windowKey);
    }
    
    // clearing part
    core.cleanProcesses();
    core.logSpecific("Client polled", req.body.windowKey);
    
});

server.get('/initdata', /*commandMiddleware, */function(req, res)
{
    core.logSpecific("Initialization data request", req.body.windowKey);

    res.writeHead(200, { "Content-Type": "application/json"});

    var jsonObj = new Object();
    jsonObj.versions = core.getDependencyVersionsText();
    jsonObj.version = core.getVersion();
    jsonObj.title = core.getTitle();
    res.end(JSON.stringify(jsonObj));
});

/*
 * Catch all the rest. Error reporting for unknown routes
 */
server.use(function(req, res, next)
{
    core.logSpecific(req.url, null);
    res.status(404).send("Sorry can't find that!");
});

lib.addErrorHandler(server);

//================================================================
// Initialization Code
//================================================================

core.logNormal('===============================');
core.logNormal('| ' + core.getTitle() + ' ' + core.getVersion() + ' |');
core.logNormal('===============================');

core.addDependency("clafer", ["-V"], "Clafer Compiler", true);
core.addDependency("java", ["-version"], "Java", true);

var dirReplacementMap = [
        {
            "needle": "$dirname$", 
            "replacement": __dirname + "/Backends"
        }
    ];

for (var i = 0; i < backendConfig.backends.length; i++)
{
    core.addDependency(backendConfig.backends[i].tool, core.replaceTemplateList(backendConfig.backends[i].tool_version_args, dirReplacementMap), backendConfig.backends[i].label, false);
}

core.runWithDependencyCheck(function(){
    server.listen(port);
    core.logNormal('======================================');
    core.logNormal('Ready. Listening on port ' + port);        
});