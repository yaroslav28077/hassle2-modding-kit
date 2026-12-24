local HERE = debug.getinfo(1, "S").source:gsub("^@", ""):gsub("/", "\\")
local GAME = HERE:match("^(.*)\\Binaries\\Win64\\") or "..\\.."
local WORLD_FILE = GAME .. "\\Content\\UserInterface\\Main\\apex-world.txt"
local function say(s) print("[ApexWorld] " .. tostring(s) .. "\n") end

local lastRaw = ""
local function parseWorld(jsonStr)
    local hour = tonumber(jsonStr:match('"hour"%s*:%s*(%d+)'))
    local weather = jsonStr:match('"weather"%s*:%s*"([%a_]+)"')
    local filter = jsonStr:match('"filter"%s*:%s*"([%a_]+)"')
    return hour, weather, filter
end

local function applyToWorld(hour, weather)
    if hour then
        pcall(function()
            local sky = FindFirstOf("Ultra_Dynamic_Sky_C")
            if sky and sky:IsValid() then
                -- Ultra Dynamic Sky uses 0..2400 Time of Day
                sky.TimeOfDay = (hour % 24) * 100.0
            end
        end)
        pcall(function()
            local sun = FindFirstOf("DirectionalLight")
            if sun and sun:IsValid() then
                local pitch = -90.0
                if hour >= 6 and hour <= 18 then
                    pitch = -10.0 - ((hour - 6) / 12.0) * 160.0
                else
                    pitch = 15.0
                end
                sun:K2_SetActorRotation({ Pitch = pitch, Yaw = -40.0, Roll = 0.0 }, false)
            end
        end)
    end
    if weather then
        pcall(function()
            local udy = FindFirstOf("Ultra_Dynamic_Weather_C")
            if udy and udy:IsValid() and udy.ChangeWeather then
                say("weather actor detected: " .. tostring(weather))
            end
        end)
    end
end

local function poll()
    local f = io.open(WORLD_FILE, "rb")
    if not f then return end
    local content = f:read("*a") or ""
    f:close()
    local body = content:match("\n({.+})")
    if not body or body == lastRaw then return end
    lastRaw = body
    local hour, weather, filter = parseWorld(body)
    say(string.format("apply hour=%s weather=%s filter=%s", tostring(hour), tostring(weather), tostring(filter)))
    applyToWorld(hour, weather)
end

LoopInGameThreadWithDelay(250, function()
    local ok, err = pcall(poll)
    if not ok then say("error: " .. tostring(err)) end
end)

say("started, watching " .. WORLD_FILE)
